import { join, resolve } from "node:path";
import { readDuration } from "../duration/index.js";
import { CACHE_PATH } from "../paths.js";
import { DurationCache } from "./cache.js";
import {
  listVideoFiles,
  normalizeExtensions,
  readRoot,
  statVideoFiles,
  type VideoFile,
} from "./files.js";
import { createLimiter, type Limiter } from "./limiter.js";
import { weightPerMinuteMb, type FolderStats } from "./metrics.js";

export const DEFAULT_CONCURRENCY = 16;
const CACHE_SAVE_INTERVAL_MS = 30_000;

/** Result-row name for videos that sit directly in the root folder. */
export const ROOT_FILES_NAME = "(root folder)";

export interface FolderProgress {
  total: number;
  completed: number;
  folderName?: string;
}

export interface FileProgress {
  /** Video files found in the whole tree. */
  total: number;
  /** Files finished so far (read or taken from the cache). */
  done: number;
  /** How many of `done` came from the duration cache. */
  cached: number;
}

export interface ScanOptions {
  root: string;
  /** Extensions to include; empty or omitted means the defaults. */
  extensions?: readonly string[];
  /** Max files read at once. */
  concurrency?: number;
  /** Reuse durations of unchanged files from previous scans. Default true. */
  cache?: boolean;
  /** Location of the duration cache file. Default: the project's `.cache/`. */
  cachePath?: string;
  /** Called once with `completed: 0`, then each time a folder finishes. */
  onFolderProgress?: (progress: FolderProgress) => void;
  /** Called once with `done: 0` after listing, then after every file. */
  onFileProgress?: (progress: FileProgress) => void;
  /** Called for each video whose duration could not be read. */
  onDurationFailure?: (filePath: string) => void;
}

interface FolderListing {
  name: string;
  path: string;
  files: VideoFile[];
}

/**
 * Find every video under `options.root` (at any depth) and measure its size
 * and duration. Results are grouped per immediate subfolder of the root, plus
 * one ROOT_FILES_NAME row for videos directly in the root, and sorted by size,
 * largest first. Folders without videos are left out.
 */
export async function scanTree(options: ScanOptions): Promise<FolderStats[]> {
  const root = resolve(options.root);
  const extensions = normalizeExtensions(options.extensions);

  // Phase 1: list and stat every video up front (cheap next to reading them).
  const { subfolders, files: rootFiles } = await readRoot(root);
  const listings: FolderListing[] = [
    { name: ROOT_FILES_NAME, path: root, files: await statVideoFiles(rootFiles, extensions) },
    ...(await Promise.all(
      subfolders.map(async (name) => {
        const path = join(root, name);
        return { name, path, files: await listVideoFiles(path, extensions) };
      })
    )),
  ].filter((listing) => listing.files.length > 0);

  if (!listings.length) return [];

  const cache = new DurationCache(
    options.cache === false ? null : resolve(options.cachePath ?? CACHE_PATH)
  );
  await cache.load();

  // One limiter shared by every folder, so read slots stay busy across
  // folder boundaries instead of draining at the end of each one.
  const limiter = createLimiter(Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY));

  const totalFolders = listings.length;
  let completedFolders = 0;
  options.onFolderProgress?.({ total: totalFolders, completed: 0 });

  const fileProgress: FileProgress = {
    total: listings.reduce((sum, listing) => sum + listing.files.length, 0),
    done: 0,
    cached: 0,
  };
  options.onFileProgress?.({ ...fileProgress });

  const context: MeasureContext = {
    cache,
    limiter,
    onFileDone: (fromCache) => {
      fileProgress.done += 1;
      if (fromCache) fileProgress.cached += 1;
      options.onFileProgress?.({ ...fileProgress });
    },
    onDurationFailure: options.onDurationFailure,
  };

  // Save cache progress periodically so an interrupted scan keeps its work.
  const saveTimer = setInterval(() => {
    cache.save().catch(() => {});
  }, CACHE_SAVE_INTERVAL_MS);

  try {
    // Phase 2: read durations. Files are queued folder by folder, so the
    // shared limiter finishes folders in order and progress shows up steadily.
    const results = await Promise.all(
      listings.map(async (listing) => {
        const stats = await measureFolder(listing, context);
        completedFolders += 1;
        options.onFolderProgress?.({
          total: totalFolders,
          completed: completedFolders,
          folderName: listing.name,
        });
        return stats;
      })
    );

    cache.prune(root);
    return results.sort((a, b) => b.totalSizeBytes - a.totalSizeBytes);
  } finally {
    clearInterval(saveTimer);
    await cache.save();
  }
}

interface MeasureContext {
  cache: DurationCache;
  limiter: Limiter;
  onFileDone: (fromCache: boolean) => void;
  onDurationFailure?: (filePath: string) => void;
}

/**
 * Measure one folder. Queues its reads synchronously (no await before the
 * map) so that folders enter the limiter's FIFO queue in order.
 */
async function measureFolder(
  { name, path, files }: FolderListing,
  { cache, limiter, onFileDone, onDurationFailure }: MeasureContext
): Promise<FolderStats> {
  const results = await Promise.all(
    files.map(async ({ path: filePath, size, mtimeMs }) => {
      const cached = cache.get(filePath, size, mtimeMs);
      if (cached !== null) {
        onFileDone(true);
        return { size, duration: cached as number | null };
      }

      const duration = await limiter(() => readDuration(filePath));
      if (duration !== null) {
        cache.set(filePath, size, mtimeMs, duration);
      } else {
        onDurationFailure?.(filePath);
      }
      onFileDone(false);
      return { size, duration };
    })
  );

  let totalDurationSeconds = 0;
  let totalSizeBytes = 0;
  let durationFailures = 0;
  for (const { size, duration } of results) {
    totalSizeBytes += size;
    if (duration === null) durationFailures += 1;
    else totalDurationSeconds += duration;
  }

  return {
    name,
    path,
    videoCount: results.length,
    totalDurationSeconds,
    totalSizeBytes,
    weightPerMinuteMb: weightPerMinuteMb(totalSizeBytes, totalDurationSeconds),
    durationFailures,
  };
}
