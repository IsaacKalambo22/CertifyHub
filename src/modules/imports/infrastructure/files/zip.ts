import "server-only";
import { inflateRawSync } from "node:zlib";
import { FileRejectedError } from "../../domain/limits";

/**
 * Just enough of a ZIP reader for XLSX files: the central directory, stored
 * and deflated entries. Encrypted, ZIP64 and multi-disk archives are refused.
 * Every byte unpacked counts against one budget, checked while inflating (not
 * trusted from the archive's own size fields), which stops zip bombs.
 */
export class ZipReader {
  private readonly entries = new Map<string, Entry>();
  private remaining: number;

  constructor(
    private readonly bytes: Uint8Array,
    budget: number,
  ) {
    this.remaining = budget;
    this.readDirectory();
  }

  names(): string[] {
    return [...this.entries.keys()];
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  /** The entry as UTF-8 text, or null if absent. */
  text(name: string): string | null {
    const data = this.read(name);
    if (data === null) return null;
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(data);
    } catch {
      throw new FileRejectedError("malformed");
    }
  }

  private read(name: string): Uint8Array | null {
    const entry = this.entries.get(name);
    if (!entry) return null;
    const view = this.view();
    const at = entry.localHeaderOffset;
    if (at + 30 > this.bytes.length || view.getUint32(at, true) !== LOCAL_HEADER) throw new FileRejectedError("malformed");
    const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
    const end = start + entry.compressedSize;
    if (end > this.bytes.length) throw new FileRejectedError("malformed");
    const packed = this.bytes.subarray(start, end);

    let data: Uint8Array;
    if (entry.method === STORED) {
      data = packed;
    } else {
      try {
        // Allow one byte more than the budget, so "exactly at the limit" and "over it" can be told apart.
        data = inflateRawSync(packed, { maxOutputLength: this.remaining + 1 });
      } catch (error) {
        if (error instanceof RangeError || (error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") {
          throw new FileRejectedError("too_big_unzipped");
        }
        throw new FileRejectedError("malformed");
      }
    }
    if (data.length > this.remaining) throw new FileRejectedError("too_big_unzipped");
    this.remaining -= data.length;
    return data;
  }

  private view(): DataView {
    return new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
  }

  private readDirectory(): void {
    const view = this.view();
    const length = this.bytes.length;
    // The end-of-directory record is in the last 22 bytes plus at most a 64 KiB comment.
    let eocd = -1;
    for (let i = length - 22; i >= Math.max(0, length - 22 - 0xffff); i -= 1) {
      if (view.getUint32(i, true) === END_OF_DIRECTORY) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new FileRejectedError("malformed");
    const disk = view.getUint16(eocd + 4, true);
    const count = view.getUint16(eocd + 10, true);
    const size = view.getUint32(eocd + 12, true);
    const offset = view.getUint32(eocd + 16, true);
    if (disk !== 0 || count === 0xffff || offset === 0xffffffff || offset + size > length) throw new FileRejectedError("malformed");
    if (count > MAX_ENTRIES) throw new FileRejectedError("malformed");

    const decoder = new TextDecoder("utf-8");
    let at = offset;
    for (let n = 0; n < count; n += 1) {
      if (at + 46 > length || view.getUint32(at, true) !== DIRECTORY_HEADER) throw new FileRejectedError("malformed");
      const flags = view.getUint16(at + 8, true);
      const method = view.getUint16(at + 10, true);
      const compressedSize = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true);
      const extraLength = view.getUint16(at + 30, true);
      const commentLength = view.getUint16(at + 32, true);
      const localHeaderOffset = view.getUint32(at + 42, true);
      if (flags & 0x1) throw new FileRejectedError("malformed"); // encrypted
      if (method !== STORED && method !== DEFLATED) throw new FileRejectedError("malformed");
      if (compressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) throw new FileRejectedError("malformed"); // ZIP64
      const name = decoder.decode(this.bytes.subarray(at + 46, at + 46 + nameLength));
      this.entries.set(name, { method, compressedSize, localHeaderOffset });
      at += 46 + nameLength + extraLength + commentLength;
    }
  }
}

type Entry = { method: number; compressedSize: number; localHeaderOffset: number };

const LOCAL_HEADER = 0x04034b50;
const DIRECTORY_HEADER = 0x02014b50;
const END_OF_DIRECTORY = 0x06054b50;
const STORED = 0;
const DEFLATED = 8;
/** A workbook has a few dozen parts; thousands means something else. */
const MAX_ENTRIES = 2000;

/** ZIP's local file header signature, "PK\x03\x04". */
export const isZip = (bytes: Uint8Array) =>
  bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
