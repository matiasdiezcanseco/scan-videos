import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { copyFile, mkdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT_FILES_NAME, scanTree, type FileProgress } from "../src/core/scan.js";
import type { FolderStats } from "../src/core/metrics.js";
import { fixture, tempDir } from "./helpers.js";

/**
 * Tree layout:
 *   loose.mkv                              (directly in the root)
 *   A/Deep/Deeper/one.mkv, A/two.mp4       (header-parsed, nested at any depth)
 *   B/one.webm, B/two.avi, B/notes.txt     (AVI goes through ffprobe; .txt ignored)
 *   Empty/Nested/                          (no videos: left out of the results)
 */
describe("scanning a folder tree", () => {
  let dir: string;
  let cleanup: () => Promise<void>;
  let root: string;
  let cachePath: string;

  beforeEach(async () => {
    ({ dir, cleanup } = await tempDir());
    root = join(dir, "videos");
    cachePath = join(dir, "cache", "durations.json");
    await mkdir(join(root, "A", "Deep", "Deeper"), { recursive: true });
    await mkdir(join(root, "B"), { recursive: true });
    await mkdir(join(root, "Empty", "Nested"), { recursive: true });
    await copyFile(fixture("sample.mkv"), join(root, "loose.mkv"));
    await copyFile(fixture("sample.mkv"), join(root, "A", "Deep", "Deeper", "one.mkv"));
    await copyFile(fixture("moov-at-end.mp4"), join(root, "A", "two.mp4"));
    await copyFile(fixture("sample.webm"), join(root, "B", "one.webm"));
    await copyFile(fixture("sample.avi"), join(root, "B", "two.avi"));
    await writeFile(join(root, "B", "notes.txt"), "not a video");
  });
  afterEach(() => cleanup());

  /** Scan and also return the final file-progress payload. */
  async function scan(options: { cache?: boolean } = {}) {
    let last: FileProgress | undefined;
    const folders = await scanTree({
      root,
      cachePath,
      cache: options.cache,
      onFileProgress: (p: FileProgress) => (last = p),
    });
    return { folders, progress: last! };
  }

  const byName = (folders: FolderStats[], name: string) => folders.find((f) => f.name === name)!;

  test("finds videos at any depth, groups them by top-level folder", async () => {
    const { folders, progress } = await scan();

    assert.deepEqual(folders.map((f) => f.name).sort(), [ROOT_FILES_NAME, "A", "B"].sort());
    for (const [name, count] of [["A", 2], ["B", 2], [ROOT_FILES_NAME, 1]] as const) {
      const folder = byName(folders, name);
      assert.equal(folder.videoCount, count, name);
      assert.equal(folder.durationFailures, 0, name);
      assert.ok(Math.abs(folder.totalDurationSeconds - 2 * count) < 0.05, `${name}: ${folder.totalDurationSeconds}`);
      assert.ok(folder.weightPerMinuteMb > 0);
    }
    assert.equal(byName(folders, ROOT_FILES_NAME).path, root);
    assert.deepEqual(progress, { total: 5, done: 5, cached: 0 });

    // Sorted by size, largest first.
    const sizes = folders.map((f) => f.totalSizeBytes);
    assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));
  });

  test("a tree without videos gives no rows", async () => {
    const emptyRoot = join(dir, "nothing");
    await mkdir(join(emptyRoot, "sub"), { recursive: true });
    await writeFile(join(emptyRoot, "readme.txt"), "x");
    assert.deepEqual(await scanTree({ root: emptyRoot, cachePath }), []);
  });

  test("second scan takes every duration from the cache", async () => {
    const first = await scan();
    const second = await scan();
    assert.deepEqual(second.progress, { total: 5, done: 5, cached: 5 });
    assert.deepEqual(second.folders, first.folders);
  });

  test("a modified file is re-read", async () => {
    await scan();
    const file = join(root, "A", "Deep", "Deeper", "one.mkv");
    const later = new Date((await stat(file)).mtimeMs + 60_000);
    await utimes(file, later, later);
    assert.equal((await scan()).progress.cached, 4);
  });

  test("deleted files are pruned from the cache", async () => {
    await scan();
    await rm(join(root, "B", "one.webm"));
    await scan();
    const cache = JSON.parse(await readFile(cachePath, "utf8"));
    assert.equal(Object.keys(cache.entries).length, 4);
  });

  test("--no-cache neither reads nor writes the cache", async () => {
    await scan({ cache: false });
    await assert.rejects(stat(cachePath), { code: "ENOENT" });
  });

  test("missing root folder is a clear error", async () => {
    await assert.rejects(scanTree({ root: join(dir, "missing"), cachePath }), /Directory not found/);
  });
});
