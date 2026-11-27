import { readFileSync } from "node:fs";

/** A decoded mono recording. */
export interface Recording {
  sampleRate: number;
  samples: Float32Array;
}

/** Reads a 16-bit PCM WAV file, keeping the first channel. */
export function readWav(path: string): Recording {
  const file = readFileSync(path);
  if (file.toString("ascii", 0, 4) !== "RIFF" || file.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error(`${path} is not a WAV file`);
  }
  let sampleRate = 0;
  let channels = 1;
  let offset = 12;
  while (offset + 8 <= file.length) {
    const id = file.toString("ascii", offset, offset + 4);
    const size = file.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      if (file.readUInt16LE(body) !== 1 || file.readUInt16LE(body + 14) !== 16) {
        throw new Error(`${path} is not 16-bit PCM`);
      }
      channels = file.readUInt16LE(body + 2);
      sampleRate = file.readUInt32LE(body + 4);
    } else if (id === "data") {
      const count = Math.floor(Math.min(size, file.length - body) / (2 * channels));
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        samples[i] = file.readInt16LE(body + i * 2 * channels) / 32768;
      }
      return { sampleRate, samples };
    }
    offset = body + size + (size % 2);
  }
  throw new Error(`${path} has no data chunk`);
}
