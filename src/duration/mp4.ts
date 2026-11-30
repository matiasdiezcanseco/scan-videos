import type { ChunkReader } from "./chunk-reader.js";

/** MP4/MOV/M4V: the duration lives in moov > mvhd (duration / timescale). */
const MAX_BOXES = 64;

interface Box {
  type: string;
  start: number;
  headerLength: number;
  size: number;
}

async function readBoxHeader(
  reader: ChunkReader,
  position: number,
  limit: number
): Promise<Box | null> {
  const buf = await reader.read(position, 16);
  if (buf.length < 8) return null;
  let size = buf.readUInt32BE(0);
  const type = buf.toString("latin1", 4, 8);
  let headerLength = 8;
  if (size === 1) {
    if (buf.length < 16) return null;
    size = Number(buf.readBigUInt64BE(8));
    headerLength = 16;
  } else if (size === 0) {
    size = limit - position; // Box extends to the end of its parent.
  }
  if (size < headerLength) return null;
  return { type, start: position, headerLength, size };
}

/** Find a child box of `type` between `start` and `end`. */
async function findBox(
  reader: ChunkReader,
  type: string,
  start: number,
  end: number
): Promise<Box | null> {
  let position = start;
  for (let i = 0; i < MAX_BOXES && position + 8 <= end; i++) {
    const box = await readBoxHeader(reader, position, end);
    if (!box) return null;
    if (box.type === type) return box;
    position += box.size;
  }
  return null;
}

export async function readMp4Duration(reader: ChunkReader): Promise<number | null> {
  const fileSize = await reader.size;

  // moov may sit before or after the (huge) mdat box; walking box headers
  // finds it either way with a handful of small reads.
  const moov = await findBox(reader, "moov", 0, fileSize);
  if (!moov) return null;
  const mvhd = await findBox(
    reader,
    "mvhd",
    moov.start + moov.headerLength,
    moov.start + moov.size
  );
  if (!mvhd) return null;

  const body = await reader.read(mvhd.start + mvhd.headerLength, 32);
  const version = body[0];
  let timescale: number;
  let duration: number;
  if (version === 1) {
    if (body.length < 32) return null;
    timescale = body.readUInt32BE(20);
    duration = Number(body.readBigUInt64BE(24));
    if (body.readBigUInt64BE(24) === 0xffffffffffffffffn) return null;
  } else {
    if (body.length < 20) return null;
    timescale = body.readUInt32BE(12);
    duration = body.readUInt32BE(16);
    if (duration === 0xffffffff) return null;
  }

  // Fragmented MP4s leave mvhd duration at 0; let ffprobe handle those.
  if (!timescale || !duration) return null;
  return duration / timescale;
}
