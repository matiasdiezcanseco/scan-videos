import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
export const fixture = (name: string) => join(FIXTURES, name);

/** Create a temp directory and return it with a cleanup function. */
export async function tempDir(): Promise<{ dir: string; cleanup: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), "scan-videos-test-"));
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

// ------------------------------------------------------ EBML (Matroska) bytes

/** Encode an EBML data size as an 8-byte vint (simple and always valid). */
function size8(n: number): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(n));
  buf[0] |= 0x01; // length marker for an 8-byte vint
  return buf;
}

/** EBML IDs are written as-is (their length marker is part of the value). */
function idBytes(id: number): Buffer {
  const hex = id.toString(16);
  return Buffer.from(hex.length % 2 ? `0${hex}` : hex, "hex");
}

/** An EBML element: ID + size + payload. */
export function el(id: number, payload: Buffer): Buffer {
  return Buffer.concat([idBytes(id), size8(payload.length), payload]);
}

/** An element with "unknown" size (all ones), as live-streamed files use. */
export function elUnknownSize(id: number, payload: Buffer): Buffer {
  const unknown = Buffer.from([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  return Buffer.concat([idBytes(id), unknown, payload]);
}

export const uint = (n: number, bytes = 4) => {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(n));
  return buf.subarray(8 - bytes);
};
export const float64 = (n: number) => {
  const buf = Buffer.alloc(8);
  buf.writeDoubleBE(n);
  return buf;
};
export const float32 = (n: number) => {
  const buf = Buffer.alloc(4);
  buf.writeFloatBE(n);
  return buf;
};

export const ID = {
  EBML: 0x1a45dfa3,
  Segment: 0x18538067,
  SeekHead: 0x114d9b74,
  Seek: 0x4dbb,
  SeekID: 0x53ab,
  SeekPosition: 0x53ac,
  Info: 0x1549a966,
  TimecodeScale: 0x2ad7b1,
  Duration: 0x4489,
  Cluster: 0x1f43b675,
  Void: 0xec,
} as const;

export const ebmlHeader = () => el(ID.EBML, el(0x4282, Buffer.from("matroska")));
