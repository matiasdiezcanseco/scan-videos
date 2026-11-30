import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readContainerDuration } from "../src/duration/index.js";
import {
  ID,
  ebmlHeader,
  el,
  elUnknownSize,
  fixture,
  float32,
  float64,
  tempDir,
  uint,
} from "./helpers.js";

const close = (actual: number | null, expected: number) => {
  assert.notEqual(actual, null);
  assert.ok(Math.abs(actual! - expected) < 0.01, `${actual} != ${expected}`);
};

describe("readContainerDuration: real files made by ffmpeg", () => {
  test("Matroska", async () => close(await readContainerDuration(fixture("sample.mkv")), 2));
  test("WebM", async () => close(await readContainerDuration(fixture("sample.webm")), 2));
  test("MP4 with moov after mdat", async () =>
    close(await readContainerDuration(fixture("moov-at-end.mp4")), 2));
  test("MP4 with moov first (faststart)", async () =>
    close(await readContainerDuration(fixture("faststart.mp4")), 2));
  test("fragmented MP4 has no header duration -> null (ffprobe fallback)", async () =>
    assert.equal(await readContainerDuration(fixture("fragmented.mp4")), null));
  test("unsupported container -> null", async () =>
    assert.equal(await readContainerDuration(fixture("sample.avi")), null));
  test("missing file -> null", async () =>
    assert.equal(await readContainerDuration(fixture("nope.mkv")), null));
});

describe("readContainerDuration: Matroska layouts", () => {
  async function durationOf(bytes: Buffer): Promise<number | null> {
    const { dir, cleanup } = await tempDir();
    try {
      const path = join(dir, "x.mkv");
      await writeFile(path, bytes);
      return await readContainerDuration(path);
    } finally {
      await cleanup();
    }
  }

  const info = (...fields: Buffer[]) => el(ID.Info, Buffer.concat(fields));
  const duration64 = (ticks: number) => el(ID.Duration, float64(ticks));

  test("Info right after the EBML header, default 1 ms timecode scale", async () => {
    const file = Buffer.concat([ebmlHeader(), el(ID.Segment, info(duration64(90_500)))]);
    close(await durationOf(file), 90.5);
  });

  test("custom TimecodeScale and 4-byte float duration", async () => {
    const file = Buffer.concat([
      ebmlHeader(),
      el(ID.Segment, info(el(ID.TimecodeScale, uint(1_000_000_000)), el(ID.Duration, float32(42)))),
    ]);
    close(await durationOf(file), 42);
  });

  test("segment with unknown size", async () => {
    const file = Buffer.concat([ebmlHeader(), elUnknownSize(ID.Segment, info(duration64(1500)))]);
    close(await durationOf(file), 1.5);
  });

  test("Info located past a Cluster through the SeekHead", async () => {
    // Segment body: SeekHead -> Cluster -> Info. The top-level walk stops at
    // the Cluster, so Info is only reachable via its SeekHead position.
    const cluster = el(ID.Cluster, Buffer.alloc(100 * 1024)); // beyond the 64 KB prefix
    const infoElement = info(duration64(7000));
    const seekHeadFor = (position: number) =>
      el(
        ID.SeekHead,
        el(
          ID.Seek,
          Buffer.concat([el(ID.SeekID, uint(ID.Info)), el(ID.SeekPosition, uint(position, 8))])
        )
      );
    // SeekHead size doesn't depend on the position value (fixed 8 bytes).
    const seekHeadLength = seekHeadFor(0).length;
    const segmentBody = Buffer.concat([
      seekHeadFor(seekHeadLength + cluster.length),
      cluster,
      infoElement,
    ]);
    close(await durationOf(Buffer.concat([ebmlHeader(), el(ID.Segment, segmentBody)])), 7);
  });

  test("Void padding before Info is skipped", async () => {
    const file = Buffer.concat([
      ebmlHeader(),
      el(ID.Segment, Buffer.concat([el(ID.Void, Buffer.alloc(200)), info(duration64(3000))])),
    ]);
    close(await durationOf(file), 3);
  });

  test("Info without Duration -> null", async () => {
    const file = Buffer.concat([
      ebmlHeader(),
      el(ID.Segment, info(el(ID.TimecodeScale, uint(1_000_000)))),
    ]);
    assert.equal(await durationOf(file), null);
  });

  test("truncated file -> null", async () => {
    const full = Buffer.concat([ebmlHeader(), el(ID.Segment, info(duration64(1000)))]);
    assert.equal(await durationOf(full.subarray(0, 30)), null);
  });
});
