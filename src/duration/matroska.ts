import type { ChunkReader } from "./chunk-reader.js";

/**
 * Matroska/WebM: the duration lives in Segment > Info > Duration, scaled by
 * Info > TimecodeScale. Info usually sits near the start of the file; when it
 * doesn't, the SeekHead points to it.
 */
export const EBML_ID = 0x1a45dfa3;
const SEGMENT_ID = 0x18538067;
const SEEK_HEAD_ID = 0x114d9b74;
const SEEK_ID = 0x4dbb;
const SEEK_ID_ID = 0x53ab;
const SEEK_POSITION_ID = 0x53ac;
const INFO_ID = 0x1549a966;
const TIMECODE_SCALE_ID = 0x2ad7b1;
const DURATION_ID = 0x4489;
const CLUSTER_ID = 0x1f43b675;

const MAX_ELEMENT_HEADER = 12; // 4-byte ID + 8-byte size
const MAX_INFO_BYTES = 64 * 1024;
const MAX_TOP_LEVEL_STEPS = 64;

interface ElementHeader {
  id: number;
  /** Data size in bytes, or null for "unknown size". */
  size: number | null;
  headerLength: number;
}

/** Parse an EBML element header (ID + data size) at `offset` in `buf`. */
function parseElementHeader(buf: Buffer, offset: number): ElementHeader | null {
  const id = readVint(buf, offset, true);
  if (!id) return null;
  const size = readVint(buf, offset + id.length, false);
  if (!size) return null;
  return {
    id: id.value as number,
    size: size.value,
    headerLength: id.length + size.length,
  };
}

/**
 * Read an EBML variable-length integer. IDs keep their length marker bit;
 * sizes drop it, and an all-ones size means "unknown" (returned as null).
 */
function readVint(
  buf: Buffer,
  offset: number,
  keepMarker: boolean
): { value: number | null; length: number } | null {
  if (offset >= buf.length) return null;
  const first = buf[offset];
  if (first === 0) return null;
  const length = Math.clz32(first) - 23; // 1..8
  if (offset + length > buf.length || length > 8) return null;

  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    const byte = buf[offset + i];
    value = value * 256 + byte;
    if (byte !== 0xff) allOnes = false;
  }
  return { value: !keepMarker && allOnes ? null : value, length };
}

function readUint(buf: Buffer, offset: number, length: number): number {
  let value = 0;
  for (let i = 0; i < length; i++) value = value * 256 + buf[offset + i];
  return value;
}

export async function readMatroskaDuration(reader: ChunkReader): Promise<number | null> {
  // EBML header, then the Segment that holds everything else.
  const ebml = parseElementHeader(await reader.read(0, MAX_ELEMENT_HEADER), 0);
  if (!ebml || ebml.size === null) return null;

  let position = ebml.headerLength + ebml.size;
  const segment = parseElementHeader(
    await reader.read(position, MAX_ELEMENT_HEADER),
    0
  );
  if (!segment || segment.id !== SEGMENT_ID) return null;

  const segmentStart = position + segment.headerLength;
  const fileSize = await reader.size;
  const segmentEnd =
    segment.size === null ? fileSize : Math.min(fileSize, segmentStart + segment.size);

  // Walk the Segment's top-level children until Info turns up. Info normally
  // sits near the start; if a Cluster comes first, use the SeekHead's pointer.
  let infoPosition: number | null = null;
  position = segmentStart;
  for (let step = 0; step < MAX_TOP_LEVEL_STEPS && position < segmentEnd; step++) {
    const header = parseElementHeader(
      await reader.read(position, MAX_ELEMENT_HEADER),
      0
    );
    if (!header || header.size === null) break;
    const dataStart = position + header.headerLength;

    if (header.id === INFO_ID) {
      return parseInfo(await reader.read(dataStart, Math.min(header.size, MAX_INFO_BYTES)));
    }
    if (header.id === SEEK_HEAD_ID && infoPosition === null) {
      const seekHead = await reader.read(dataStart, Math.min(header.size, MAX_INFO_BYTES));
      const relative = findInfoInSeekHead(seekHead);
      if (relative !== null) infoPosition = segmentStart + relative;
    }
    if (header.id === CLUSTER_ID) break;
    position = dataStart + header.size;
  }

  if (infoPosition !== null) {
    const header = parseElementHeader(
      await reader.read(infoPosition, MAX_ELEMENT_HEADER),
      0
    );
    if (header?.id === INFO_ID && header.size !== null) {
      return parseInfo(
        await reader.read(
          infoPosition + header.headerLength,
          Math.min(header.size, MAX_INFO_BYTES)
        )
      );
    }
  }
  return null;
}

/** Find the Info element's segment-relative position in a SeekHead body. */
function findInfoInSeekHead(buf: Buffer): number | null {
  for (const seek of children(buf)) {
    if (seek.id !== SEEK_ID) continue;
    let id: number | null = null;
    let seekPosition: number | null = null;
    for (const field of children(seek.data)) {
      if (field.id === SEEK_ID_ID) id = readUint(field.data, 0, field.data.length);
      if (field.id === SEEK_POSITION_ID) {
        seekPosition = readUint(field.data, 0, field.data.length);
      }
    }
    if (id === INFO_ID && seekPosition !== null) return seekPosition;
  }
  return null;
}

/** Duration in seconds from an Info element body. */
function parseInfo(buf: Buffer): number | null {
  let timecodeScale = 1_000_000; // Matroska default: 1 ms per tick.
  let duration: number | null = null;

  for (const field of children(buf)) {
    if (field.id === TIMECODE_SCALE_ID && field.data.length > 0) {
      timecodeScale = readUint(field.data, 0, field.data.length);
    } else if (field.id === DURATION_ID) {
      if (field.data.length === 4) duration = field.data.readFloatBE(0);
      else if (field.data.length === 8) duration = field.data.readDoubleBE(0);
    }
  }

  if (duration === null || !Number.isFinite(duration) || duration <= 0) {
    return null;
  }
  return (duration * timecodeScale) / 1e9;
}

/** Iterate the complete child elements contained in `buf`. */
function* children(buf: Buffer): Generator<{ id: number; data: Buffer }> {
  let offset = 0;
  while (offset < buf.length) {
    const header = parseElementHeader(buf, offset);
    if (!header || header.size === null) return;
    const start = offset + header.headerLength;
    const end = start + header.size;
    if (end > buf.length) return;
    yield { id: header.id, data: buf.subarray(start, end) };
    offset = end;
  }
}
