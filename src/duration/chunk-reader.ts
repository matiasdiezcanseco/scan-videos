import type { FileHandle } from "node:fs/promises";

/** Serves reads from a cached prefix of the file, fetching more on demand. */
export class ChunkReader {
  private static readonly PREFIX_BYTES = 64 * 1024;
  private prefix: Buffer | null = null;
  readonly size: Promise<number>;

  constructor(private readonly handle: FileHandle) {
    this.size = handle.stat().then((s) => s.size);
  }

  async read(position: number, length: number): Promise<Buffer> {
    if (!this.prefix) {
      const buffer = Buffer.alloc(ChunkReader.PREFIX_BYTES);
      const { bytesRead } = await this.handle.read(buffer, 0, buffer.length, 0);
      this.prefix = buffer.subarray(0, bytesRead);
    }
    if (position + length <= this.prefix.length) {
      return this.prefix.subarray(position, position + length);
    }
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await this.handle.read(buffer, 0, length, position);
    return buffer.subarray(0, bytesRead);
  }
}
