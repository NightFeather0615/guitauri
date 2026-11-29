/** Archives made here, read back by the reader of the app. */
import { deflateRawSync } from "node:zlib";
import { describe, expect, test } from "vitest";
import { readZip } from "../src/zip";

interface Packed {
  name: string;
  data: Uint8Array;
  deflate?: boolean;
  encrypted?: boolean;
  method?: number;
}

/** Writes a ZIP archive, with `comment` after its last record. */
function zip(files: Packed[], comment = ""): Blob {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  const encoder = new TextEncoder();
  for (const file of files) {
    const name = encoder.encode(file.name);
    const body = file.deflate ? new Uint8Array(deflateRawSync(file.data)) : file.data;
    const method = file.method ?? (file.deflate ? 8 : 0);
    const flags = (file.encrypted ? 1 : 0) | 0x800;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(6, flags, true);
    local.setUint16(8, method, true);
    local.setUint32(18, body.length, true);
    local.setUint32(22, file.data.length, true);
    local.setUint16(26, name.length, true);
    // An extra field in the local header only, as some programs write.
    local.setUint16(28, 4, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(8, flags, true);
    entry.setUint16(10, method, true);
    entry.setUint32(20, body.length, true);
    entry.setUint32(24, file.data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), name, new Uint8Array(4), body);
    directory.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + 4 + body.length;
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0);
  const note = encoder.encode(comment);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  end.setUint16(20, note.length, true);
  return new Blob([...parts, ...directory, new Uint8Array(end.buffer), note] as BlobPart[]);
}

const text = (value: string) => new TextEncoder().encode(value);
const read = async (buffer: Promise<ArrayBuffer>) => new TextDecoder().decode(await buffer);

describe("reading a ZIP archive", () => {
  test("files stored as they are and deflated ones come out whole", async () => {
    const long = "a long line of text, over and over. ".repeat(500);
    const entries = await readZip(
      zip([
        { name: "song_drums.wav", data: text("drums") },
        { name: "stems/song_guitar.wav", data: text(long), deflate: true },
        { name: "für später.txt", data: text("with an umlaut") },
      ]),
    );
    expect(entries.map((entry) => [entry.name, entry.size])).toEqual([
      ["song_drums.wav", 5],
      ["stems/song_guitar.wav", long.length],
      ["für später.txt", 14],
    ]);
    expect(await read(entries[0].bytes())).toBe("drums");
    expect(await read(entries[1].bytes())).toBe(long);
    expect(await read(entries[2].bytes())).toBe("with an umlaut");
  });

  test("folders are left out, and a comment at the end is no hindrance", async () => {
    const entries = await readZip(
      zip(
        [
          { name: "stems/", data: new Uint8Array(0) },
          { name: "stems/one.wav", data: text("1") },
        ],
        "made for a test",
      ),
    );
    expect(entries.map((entry) => entry.name)).toEqual(["stems/one.wav"]);
  });

  test("an empty archive has no files", async () => {
    expect(await readZip(zip([]))).toEqual([]);
  });

  test("what is no archive is turned down", async () => {
    await expect(readZip(new Blob(["RIFF and then some audio"]))).rejects.toThrow("not a ZIP archive");
    await expect(readZip(new Blob([]))).rejects.toThrow("not a ZIP archive");
  });

  test("a file that cannot be unpacked says so when it is asked for", async () => {
    const entries = await readZip(
      zip([
        { name: "secret.wav", data: text("x"), encrypted: true },
        { name: "odd.wav", data: text("x"), method: 12 },
        { name: "fine.wav", data: text("fine") },
      ]),
    );
    await expect(entries[0].bytes()).rejects.toThrow("encrypted");
    await expect(entries[1].bytes()).rejects.toThrow("cannot be read");
    expect(await read(entries[2].bytes())).toBe("fine");
  });
});
