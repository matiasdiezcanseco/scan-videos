import { readdir, stat } from "node:fs/promises";
import { extname, join } from "node:path";

export const DEFAULT_VIDEO_EXTENSIONS = [
  ".mp4",
  ".mkv",
  ".avi",
  ".mov",
  ".wmv",
  ".flv",
  ".webm",
  ".mpg",
  ".mpeg",
  ".m4v",
] as const;

export interface VideoFile {
  path: string;
  size: number;
  mtimeMs: number;
}

/** Lower-case, dot-prefixed extension set; empty input means the defaults. */
export function normalizeExtensions(extensions?: readonly string[]): Set<string> {
  const cleaned = (extensions ?? [])
    .map((ext) => ext.trim().toLowerCase())
    .filter(Boolean)
    .map((ext) => (ext.startsWith(".") ? ext : `.${ext}`));
  return new Set(cleaned.length ? cleaned : DEFAULT_VIDEO_EXTENSIONS);
}

export interface RootListing {
  /** Names of the root's immediate subfolders; each becomes one result row. */
  subfolders: string[];
  /** Full paths of files directly inside the root (any type). */
  files: string[];
}

/** The root's immediate contents. Throws a readable error if it isn't a folder. */
export async function readRoot(root: string): Promise<RootListing> {
  await ensureDirectory(root);
  const entries = await readdir(root, { withFileTypes: true });
  return {
    subfolders: entries.filter((e) => e.isDirectory()).map((e) => e.name),
    files: entries.filter((e) => e.isFile()).map((e) => join(root, e.name)),
  };
}

/** Every video under `folder`, at any depth, sorted by path. */
export async function listVideoFiles(folder: string, extensions: Set<string>): Promise<VideoFile[]> {
  const paths: string[] = [];
  await walk(folder, (filePath) => paths.push(filePath));
  return statVideoFiles(paths, extensions);
}

/** Keep the paths with a video extension, sorted, with their size and mtime. */
export function statVideoFiles(paths: readonly string[], extensions: Set<string>): Promise<VideoFile[]> {
  const videos = paths.filter((path) => extensions.has(extname(path).toLowerCase())).sort();
  return Promise.all(
    videos.map(async (path) => {
      const { size, mtimeMs } = await stat(path);
      return { path, size, mtimeMs };
    })
  );
}

/** Recursively list regular files, reading sibling directories in parallel. */
async function walk(directory: string, onFile: (filePath: string) => void): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true });
  const subdirectories: Promise<void>[] = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      subdirectories.push(walk(fullPath, onFile));
    } else if (entry.isFile()) {
      onFile(fullPath);
    }
  }
  await Promise.all(subdirectories);
}

async function ensureDirectory(path: string): Promise<void> {
  let isDirectory: boolean;
  try {
    isDirectory = (await stat(path)).isDirectory();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`Directory not found: ${path}`);
    }
    throw error;
  }
  if (!isDirectory) {
    throw new Error(`${path} exists but is not a directory.`);
  }
}
