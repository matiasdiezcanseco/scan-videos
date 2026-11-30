import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { DurationCache } from "../src/core/cache.js";
import { createLimiter } from "../src/core/limiter.js";
import { flagFolders, sortFolders, totals, weightPerMinuteMb, type FolderStats } from "../src/core/metrics.js";
import { normalizeExtensions } from "../src/core/files.js";
import { tempDir } from "./helpers.js";

describe("DurationCache", () => {
  const file = `${sep}videos${sep}Folder${sep}clip1.mkv`;

  test("hit only when size and mtime both match", () => {
    const cache = new DurationCache(null);
    cache.set(file, 100, 5, 1440);
    assert.equal(cache.get(file, 100, 5), 1440);
    assert.equal(cache.get(file, 101, 5), null);
    assert.equal(cache.get(file, 100, 6), null);
    assert.equal(cache.get(`${file}x`, 100, 5), null);
  });

  test("round-trips through disk", async () => {
    const { dir, cleanup } = await tempDir();
    try {
      const path = join(dir, "nested", "cache.json");
      const first = new DurationCache(path);
      first.set(file, 100, 5, 1440);
      await first.save();

      const second = new DurationCache(path);
      await second.load();
      assert.equal(second.get(file, 100, 5), 1440);
    } finally {
      await cleanup();
    }
  });

  test("ignores a cache written by another version", async () => {
    const { dir, cleanup } = await tempDir();
    try {
      const path = join(dir, "cache.json");
      await writeFile(path, JSON.stringify({ version: 999, entries: { [file]: { size: 1, mtimeMs: 1, duration: 9 } } }));
      const cache = new DurationCache(path);
      await cache.load();
      assert.equal(cache.get(file, 1, 1), null);
    } finally {
      await cleanup();
    }
  });

  test("survives a corrupt cache file", async () => {
    const { dir, cleanup } = await tempDir();
    try {
      const path = join(dir, "cache.json");
      await writeFile(path, "{not json");
      const cache = new DurationCache(path);
      await cache.load();
      assert.equal(cache.get(file, 1, 1), null);
    } finally {
      await cleanup();
    }
  });

  test("prune drops unseen entries under the root only", async () => {
    const { dir, cleanup } = await tempDir();
    try {
      const path = join(dir, "cache.json");
      const root = `${sep}lib`;
      const kept = `${root}${sep}a.mkv`;
      const gone = `${root}${sep}b.mkv`;
      const otherRoot = `${sep}other${sep}c.mkv`;
      const sibling = `${sep}library${sep}d.mkv`; // shares the "/lib" text prefix

      const seed = new DurationCache(path);
      for (const f of [kept, gone, otherRoot, sibling]) seed.set(f, 1, 1, 1);
      await seed.save();

      const cache = new DurationCache(path);
      await cache.load();
      cache.get(kept, 1, 1); // seen this scan
      cache.prune(root);
      await cache.save();

      const { entries } = JSON.parse(await readFile(path, "utf8"));
      assert.deepEqual(Object.keys(entries).sort(), [kept, otherRoot, sibling].sort());
    } finally {
      await cleanup();
    }
  });

  test("a null path never touches disk", async () => {
    const cache = new DurationCache(null);
    cache.set(file, 1, 1, 1);
    await cache.load();
    await cache.save(); // must not throw
  });
});

describe("createLimiter", () => {
  test("never runs more than the limit, and runs everything", async () => {
    const limit = createLimiter(3);
    let active = 0;
    let peak = 0;
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        limit(async () => {
          active++;
          peak = Math.max(peak, active);
          await new Promise((r) => setTimeout(r, Math.random() * 5));
          active--;
          return i;
        })
      )
    );
    assert.equal(peak, 3);
    assert.deepEqual(results, Array.from({ length: 20 }, (_, i) => i));
  });

  test("starts queued tasks in FIFO order", async () => {
    const limit = createLimiter(1);
    const started: number[] = [];
    await Promise.all(
      [0, 1, 2, 3].map((i) =>
        limit(async () => {
          started.push(i);
          await new Promise((r) => setTimeout(r, 1));
        })
      )
    );
    assert.deepEqual(started, [0, 1, 2, 3]);
  });

  test("a failing task frees its slot", async () => {
    const limit = createLimiter(1);
    await assert.rejects(limit(async () => { throw new Error("boom"); }), /boom/);
    assert.equal(await limit(async () => "ok"), "ok");
  });
});

describe("metrics", () => {
  const folder = (name: string, mbPerMin: number, bytes = 0, seconds = 0, videos = 1): FolderStats => ({
    name,
    path: name,
    videoCount: videos,
    totalDurationSeconds: seconds,
    totalSizeBytes: bytes,
    weightPerMinuteMb: mbPerMin,
    durationFailures: 0,
  });

  test("weightPerMinuteMb", () => {
    assert.equal(weightPerMinuteMb(60 * 1024 * 1024, 60), 60);
    assert.equal(weightPerMinuteMb(1024, 0), 0);
  });

  test("flagFolders keeps order and uses a strict > threshold", () => {
    const list = [folder("a", 5), folder("b", 1), folder("c", 10), folder("d", 2)];
    assert.deepEqual(flagFolders(list, 2).map((f) => f.name), ["a", "c"]);
  });

  test("totals", () => {
    const mb = 1024 * 1024;
    const all = totals([folder("a", 0, 30 * mb, 60, 2), folder("b", 0, 30 * mb, 60, 3)]);
    assert.deepEqual(all, { videos: 5, durationSeconds: 120, sizeBytes: 60 * mb, weightPerMinuteMb: 30 });
  });
});

describe("normalizeExtensions", () => {
  test("adds dots, lower-cases and trims", () => {
    assert.deepEqual([...normalizeExtensions([" MKV", ".Mp4", "", "webm "])], [".mkv", ".mp4", ".webm"]);
  });
  test("empty input means the defaults", () => {
    assert.ok(normalizeExtensions([]).has(".mkv"));
    assert.ok(normalizeExtensions([" ", ""]).has(".mp4"));
  });
});

describe("sortFolders", () => {
  const folder = (name: string, weightPerMinuteMb: number, totalSizeBytes: number): FolderStats => ({
    name,
    path: name,
    videoCount: 1,
    totalDurationSeconds: 60,
    totalSizeBytes,
    weightPerMinuteMb,
    durationFailures: 0,
  });
  // Light on disk but dense per minute vs. big on disk but efficient.
  const list = [folder("dense", 300, 10), folder("big", 20, 5000), folder("mid", 100, 800)];

  test("by weight per minute, largest first", () => {
    assert.deepEqual(sortFolders(list, "weight").map((f) => f.name), ["dense", "mid", "big"]);
  });
  test("by total size, largest first", () => {
    assert.deepEqual(sortFolders(list, "size").map((f) => f.name), ["big", "mid", "dense"]);
  });
  test("does not modify the input", () => {
    sortFolders(list, "size");
    assert.deepEqual(list.map((f) => f.name), ["dense", "big", "mid"]);
  });
});
