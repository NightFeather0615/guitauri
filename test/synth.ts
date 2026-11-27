/** A note in a synthesized test performance. */
export interface SynthNote {
  midi: number;
  /** Start time in seconds. */
  start: number;
  /** Peak amplitude; full scale is 1. */
  amplitude?: number;
  /**
   * String the note is played on. A later note on the same string cuts this
   * one off, as on a real instrument.
   */
  string?: number;
  /** Fades in without a pick attack, like a hammer-on. */
  legato?: boolean;
  /** Only the attack noise, no pitch: a knock or a click. */
  noiseOnly?: boolean;
}

export interface SynthOptions {
  sampleRate?: number;
  /** Total length in seconds. */
  duration: number;
  /** White noise level; full scale is 1. */
  noise?: number;
  /** First-order high-pass corner in Hz, imitating a small microphone. */
  highPass?: number;
  /**
   * Level of mains hum as a pickup collects it: the mains frequency and its
   * harmonics, the odd ones strongest. Full scale is 1.
   */
  hum?: number;
  /** Mains frequency in Hz for `hum`. */
  mains?: number;
  seed?: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Renders plucked-string-like notes: decaying harmonics, the upper ones
 * fading faster, with a short noise burst at each attack.
 *
 * It is a stand-in for checking the detectors, not a model of a real guitar.
 */
export function synthesize(notes: SynthNote[], options: SynthOptions): Float32Array {
  const sampleRate = options.sampleRate ?? 48000;
  const length = Math.round(options.duration * sampleRate);
  const out = new Float32Array(length);
  const random = mulberry32(options.seed ?? 1);

  for (const note of notes) {
    const frequency = 440 * 2 ** ((note.midi - 69) / 12);
    const amplitude = note.amplitude ?? 0.2;
    const begin = Math.round(note.start * sampleRate);
    // The next note on the same string damps this one.
    let cutoff = Infinity;
    if (note.string !== undefined) {
      for (const other of notes) {
        if (other.string === note.string && other.start > note.start) {
          cutoff = Math.min(cutoff, other.start);
        }
      }
    }
    const end = Math.min(length, Math.round((cutoff + 0.01) * sampleRate));
    const fadeIn = note.legato ? 0.06 : 0.003;
    for (let h = 1; h <= 12; h++) {
      const partial = frequency * h;
      if (note.noiseOnly || partial > sampleRate / 2.2) {
        break;
      }
      const gain = amplitude / h;
      const decay = 1.2 + 0.5 * h;
      const phase = random() * 2 * Math.PI;
      const step = (2 * Math.PI * partial) / sampleRate;
      for (let i = begin; i < end; i++) {
        const t = (i - begin) / sampleRate;
        const attack = Math.min(1, t / fadeIn);
        const release = Math.min(1, Math.max(0, (cutoff + 0.01 - i / sampleRate) / 0.01));
        out[i] +=
          gain * attack * release * Math.exp(-decay * t) * Math.sin(step * (i - begin) + phase);
      }
    }
    const burst = note.legato ? 0 : Math.round(0.008 * sampleRate);
    for (let i = begin; i < Math.min(length, begin + burst); i++) {
      out[i] += amplitude * 0.5 * (1 - (i - begin) / burst) * (random() * 2 - 1);
    }
  }

  const noise = options.noise ?? 0;
  if (noise > 0) {
    for (let i = 0; i < length; i++) {
      out[i] += noise * (random() * 2 - 1);
    }
  }

  const hum = options.hum ?? 0;
  if (hum > 0) {
    const mains = options.mains ?? 60;
    for (let h = 1; h <= 9; h++) {
      const gain = (hum / h) * (h % 2 === 1 ? 1 : 0.4);
      const phase = random() * 2 * Math.PI;
      const step = (2 * Math.PI * mains * h) / sampleRate;
      for (let i = 0; i < length; i++) {
        out[i] += gain * Math.sin(step * i + phase);
      }
    }
  }

  if (options.highPass !== undefined) {
    const rc = 1 / (2 * Math.PI * options.highPass);
    const alpha = rc / (rc + 1 / sampleRate);
    let previousIn = 0;
    let previousOut = 0;
    for (let i = 0; i < length; i++) {
      const x = out[i];
      previousOut = alpha * (previousOut + x - previousIn);
      previousIn = x;
      out[i] = previousOut;
    }
  }
  return out;
}

/** A chord shape: the MIDI note on strings 6 to 1, null for unplayed ones. */
export type Shape = readonly (number | null)[];

/** Open-position chord shapes. */
export const SHAPES: Record<string, Shape> = {
  Em: [40, 47, 52, 55, 59, 64],
  G: [43, 47, 50, 55, 59, 67],
  C: [null, 48, 52, 55, 60, 64],
  D: [null, null, 50, 57, 62, 66],
  Am: [null, 45, 52, 57, 60, 64],
  E: [40, 47, 52, 56, 59, 64],
  A: [null, 45, 52, 57, 61, 64],
  Dm: [null, null, 50, 57, 62, 65],
};

/** The MIDI notes of a shape, low to high. */
export function pitchesOf(shape: Shape): number[] {
  return shape.filter((midi): midi is number => midi !== null);
}

/** Notes of a shape strummed low to high, 12 ms apart. */
export function strum(shape: Shape, start: number, amplitude = 0.15): SynthNote[] {
  const notes: SynthNote[] = [];
  shape.forEach((midi, i) => {
    if (midi !== null) {
      notes.push({ midi, start: start + notes.length * 0.012, amplitude, string: 6 - i });
    }
  });
  return notes;
}
