import { open, type FileHandle } from "node:fs/promises";
import { ChunkReader } from "./chunk-reader.js";
import { probeDuration } from "./ffprobe.js";
import { EBML_ID, readMatroskaDuration } from "./matroska.js";
import { readMp4Duration } from "./mp4.js";

/**
 * Duration in seconds, or null if it can't be determined.
 *
 * Tries the container header first (a few KB of I/O), then ffprobe.
 */
export async function readDuration(filePath: string): Promise<number | null> {
  return (await readContainerDuration(filePath)) ?? (await probeDuration(filePath));
}

/**
 * Read a video's duration straight from its container header, without
 * spawning ffprobe. Only touches a few KB of the file, which matters a lot on
 * network shares where ffprobe's stream analysis reads megabytes per file.
 *
 * Supports Matroska/WebM and MP4/MOV/M4V. Returns null when the format is not
 * recognised or the header has no usable duration.
 */
export async function readContainerDuration(filePath: string): Promise<number | null> {
  let handle: FileHandle | undefined;
  try {
    handle = await open(filePath, "r");
    const reader = new ChunkReader(handle);
    const head = await reader.read(0, 16);
    if (head.length < 12) return null;

    if (head.readUInt32BE(0) === EBML_ID) {
      return await readMatroskaDuration(reader);
    }
    if (head.toString("latin1", 4, 8) === "ftyp") {
      return await readMp4Duration(reader);
    }
    return null;
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}
