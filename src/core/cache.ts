import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, sep } from "node:path";

/**
 * Bump when the way durations are measured changes in a way that alters the
 * numbers: every entry written by an older version is then ignored.
 */
const CACHE_VERSION = 1;

interface CacheEntry {
  size: number;
  mtimeMs: number;
  duration: number;
}

interface CacheFile {
  version: number;
  entries: Record<string, CacheEntry>;
}

/**
 * Persistent per-file duration cache keyed by absolute path. An entry is only
 * reused when the file's size and modification time are unchanged, so edited
 * or replaced files are always re-read.
 *
 * Constructed with `null` it is a no-op cache: nothing is read or written.
 */
export class DurationCache {
  private entries: Record<string, CacheEntry> = {};
  private readonly seen = new Set<string>();
  private dirty = false;

  constructor(private readonly path: string | null) {}

  async load(): Promise<void> {
    if (!this.path) return;
    try {
      const raw = JSON.parse(await readFile(this.path, "utf8")) as CacheFile;
      if (raw?.version === CACHE_VERSION && raw.entries) {
        this.entries = raw.entries;
      }
    } catch {
      // Missing or unreadable cache: start fresh.
    }
  }

  get(filePath: string, size: number, mtimeMs: number): number | null {
    this.seen.add(filePath);
    const entry = this.entries[filePath];
    if (entry && entry.size === size && entry.mtimeMs === mtimeMs) {
      return entry.duration;
    }
    return null;
  }

  set(filePath: string, size: number, mtimeMs: number, duration: number) {
    this.seen.add(filePath);
    this.entries[filePath] = { size, mtimeMs, duration };
    this.dirty = true;
  }

  /** Drop entries under `root` for files that were not seen in this scan. */
  prune(root: string) {
    const prefix = root.endsWith(sep) ? root : root + sep;
    for (const key of Object.keys(this.entries)) {
      if (key.startsWith(prefix) && !this.seen.has(key)) {
        delete this.entries[key];
        this.dirty = true;
      }
    }
  }

  /** Write to disk if anything changed. Atomic: write a temp file, then rename. */
  async save(): Promise<void> {
    if (!this.path || !this.dirty) return;
    this.dirty = false;
    try {
      await mkdir(dirname(this.path), { recursive: true });
      const payload: CacheFile = { version: CACHE_VERSION, entries: this.entries };
      const tmp = `${this.path}.tmp`;
      await writeFile(tmp, JSON.stringify(payload), "utf8");
      await rename(tmp, this.path);
    } catch (error) {
      this.dirty = true;
      throw error;
    }
  }
}
