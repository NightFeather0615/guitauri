/**
 * Reads the files out of a ZIP archive, one at a time and only when asked
 * for, so that an archive of large files is never in memory as a whole.
 *
 * It reads what such archives usually are: files stored as they are or
 * deflated. Archives beyond 4 GB (ZIP64) and encrypted ones are turned down.
 */

/** A file in an archive. */
export interface ZipEntry {
  /** Its path in the archive, with `/` between folders. */
  name: string;
  /** Its size once unpacked, in bytes. */
  size: number;
  /** Unpacks it. */
  bytes(): Promise<ArrayBuffer>;
}

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;

/** The record at the end of an archive, and the longest comment after it. */
const END_SIZE = 22;
const MAX_COMMENT = 0xffff;

async function view(blob: Blob, from: number, to: number): Promise<DataView> {
  return new DataView(await blob.slice(from, to).arrayBuffer());
}

/** Lists the files of an archive. Folders are left out. */
export async function readZip(archive: Blob): Promise<ZipEntry[]> {
  const tailFrom = Math.max(0, archive.size - END_SIZE - MAX_COMMENT);
  const tail = await view(archive, tailFrom, archive.size);
  let end = tail.byteLength - END_SIZE;
  while (end >= 0 && tail.getUint32(end, true) !== END) {
    end--;
  }
  if (end < 0) {
    throw new Error("not a ZIP archive");
  }
  const count = tail.getUint16(end + 10, true);
  const size = tail.getUint32(end + 12, true);
  const from = tail.getUint32(end + 16, true);
  if (count === 0xffff || size === 0xffffffff || from === 0xffffffff) {
    throw new Error("the archive is too large to read (ZIP64)");
  }
  const directory = await view(archive, from, from + size);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > directory.byteLength || directory.getUint32(at, true) !== ENTRY) {
      throw new Error("the archive is damaged");
    }
    const flags = directory.getUint16(at + 8, true);
    const method = directory.getUint16(at + 10, true);
    const packed = directory.getUint32(at + 20, true);
    const unpacked = directory.getUint32(at + 24, true);
    const nameLength = directory.getUint16(at + 28, true);
    const extraLength = directory.getUint16(at + 30, true);
    const commentLength = directory.getUint16(at + 32, true);
    const header = directory.getUint32(at + 42, true);
    const name = decoder.decode(
      new Uint8Array(directory.buffer, directory.byteOffset + at + 46, nameLength),
    );
    at += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith("/")) {
      continue;
    }
    entries.push({
      name,
      size: unpacked,
      async bytes() {
        if ((flags & 1) !== 0) {
          throw new Error(`${name} is encrypted`);
        }
        const local = await view(archive, header, header + 30);
        if (local.byteLength < 30 || local.getUint32(0, true) !== LOCAL) {
          throw new Error("the archive is damaged");
        }
        const data = header + 30 + local.getUint16(26, true) + local.getUint16(28, true);
        const body = archive.slice(data, data + packed);
        if (method === 0) {
          return body.arrayBuffer();
        }
        if (method === 8) {
          const inflated = body.stream().pipeThrough(new DecompressionStream("deflate-raw"));
          return new Response(inflated).arrayBuffer();
        }
        throw new Error(`${name} is packed in a way that cannot be read`);
      },
    });
  }
  return entries;
}
