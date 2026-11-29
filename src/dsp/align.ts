/**
 * Lays a recording of a piece against its score: at which tempo it runs, and
 * where in it the first bar begins.
 *
 * It is found in two rounds. The notes of the score, as the twelve notes
 * they are whatever the octave, are slid along those heard in the recording:
 * that places the score to a few hundredths of a second, and cannot be
 * fooled by a rhythm that repeats. Then the attacks of the score are slid
 * along the attacks heard, within a quarter of a beat of that place, which
 * is exact to a few thousandths.
 *
 * Each round also places stretches of the score on their own. If they drift
 * apart evenly, the recording runs at another tempo than was assumed, by
 * that much; what is left of their scatter says how steady it is.
 */
import { Fft } from "./fft";

/** A note as the score has it. Times are in quarter notes from the first bar. */
export interface WrittenNote {
  start: number;
  length: number;
  /** The MIDI note that sounds. */
  pitch: number;
  /** Whether it is struck here, and not held over from a note before. */
  struck: boolean;
}

/** Where a score lies in a recording. */
export interface Alignment {
  /** Quarter notes per minute that the recording runs at. */
  bpm: number;
  /**
   * Seconds into the recording at which the first bar begins. Negative when
   * the recording begins after that.
   */
  offset: number;
  /**
   * How far a stretch of the score lies from where the tempo puts it, at
   * worst, in seconds. A recording that was not played to a click shows here.
   */
  drift: number;
  /**
   * How much better the notes fit at this place than at places elsewhere: 1
   * is no better. Below about 1.1 the place is a guess.
   */
  standsOut: number;
}

/** Seconds between frames of the notes heard, and of the attacks heard. */
const NOTE_HOP = 0.02;
const ATTACK_HOP = 0.005;

/** Samples that a spectrum of the notes covers, and one of the attacks, at 48 kHz. */
const NOTE_WINDOW = 4096;
const ATTACK_WINDOW = 1024;

/** The frequencies in Hz that notes are looked for in, and attacks. */
const NOTE_BAND = [75, 2000];
const ATTACK_BAND = [80, 5000];

/** How far before and after the recording the first bar is looked for, in seconds. */
const REACH = 30;

/** The longest stretch of the score placed on its own, in seconds, and how many at most. */
const STRETCH = 20;
const MAX_STRETCHES = 10;

/**
 * A tempo is taken to be the one the score gives when, over the whole
 * score, the two come apart by less than this many seconds.
 */
const SAME_TEMPO = 0.01;

/** A power of two near `samples`. */
function windowFor(samples: number): number {
  return 2 ** Math.round(Math.log2(samples));
}

/** Frames of something heard in a recording, a fixed time apart. */
interface Frames {
  /** Seconds from one frame to the next. */
  hop: number;
  /**
   * Seconds into the recording that the first frame tells of: the middle of
   * what it covers. Left out, every place found would be early by that much.
   */
  lead: number;
  count: number;
  /** Values per frame. */
  width: number;
  values: Float32Array;
}

/**
 * The spectrum of `audio` every `hop` seconds, handed to `visit` with the
 * index of the frame. The hop is rounded to whole samples, and returned as
 * it then is: a hop that is taken for what was asked makes every time after
 * it wrong by the same share.
 */
function spectra(
  audio: Float32Array,
  sampleRate: number,
  hop: number,
  size: number,
  visit: (magnitudes: Float32Array, frame: number) => void,
): { hop: number; count: number } {
  const step = Math.max(1, Math.round(hop * sampleRate));
  const fft = new Fft(size);
  const magnitudes = new Float32Array(size / 2 + 1);
  const count = audio.length < size ? 0 : 1 + Math.floor((audio.length - size) / step);
  for (let frame = 0; frame < count; frame++) {
    fft.magnitudes(audio.subarray(frame * step, frame * step + size), magnitudes);
    visit(magnitudes, frame);
  }
  return { hop: step / sampleRate, count };
}

/** The strength of each of the twelve notes in `audio`, frame by frame, each frame of length one. */
function notesHeard(audio: Float32Array, sampleRate: number): Frames {
  const size = windowFor((NOTE_WINDOW * sampleRate) / 48000);
  const binHz = sampleRate / size;
  const first = Math.ceil(NOTE_BAND[0] / binHz);
  const last = Math.min(size / 2, Math.floor(NOTE_BAND[1] / binHz));
  const classOf = new Uint8Array(last + 1);
  for (let bin = first; bin <= last; bin++) {
    classOf[bin] = ((Math.round(69 + 12 * Math.log2((bin * binHz) / 440)) % 12) + 12) % 12;
  }
  const frames = Math.max(0, 1 + Math.floor((audio.length - size) / Math.max(1, Math.round(NOTE_HOP * sampleRate))));
  const values = new Float32Array(frames * 12);
  const { hop, count } = spectra(audio, sampleRate, NOTE_HOP, size, (magnitudes, frame) => {
    const at = frame * 12;
    let energy = 0;
    for (let bin = first; bin <= last; bin++) {
      values[at + classOf[bin]] += magnitudes[bin];
    }
    for (let i = 0; i < 12; i++) {
      energy += values[at + i] ** 2;
    }
    const norm = Math.sqrt(energy);
    if (norm > 0) {
      for (let i = 0; i < 12; i++) {
        values[at + i] /= norm;
      }
    }
  });
  return { hop, lead: size / (2 * sampleRate), count, width: 12, values };
}

/** How much is new in `audio` frame by frame: the rise of its spectrum. */
function attacksHeard(audio: Float32Array, sampleRate: number): Frames {
  const size = windowFor((ATTACK_WINDOW * sampleRate) / 48000);
  const binHz = sampleRate / size;
  const first = Math.ceil(ATTACK_BAND[0] / binHz);
  const last = Math.min(size / 2, Math.floor(ATTACK_BAND[1] / binHz));
  const before = new Float32Array(last + 1);
  const frames = Math.max(0, 1 + Math.floor((audio.length - size) / Math.max(1, Math.round(ATTACK_HOP * sampleRate))));
  const values = new Float32Array(frames);
  // Scaled so that the loudness is squeezed as much at any size of window.
  const squeeze = 100 * (size / 4);
  const { hop, count } = spectra(audio, sampleRate, ATTACK_HOP, size, (magnitudes, frame) => {
    let rise = 0;
    for (let bin = first; bin <= last; bin++) {
      const level = Math.log1p(squeeze * magnitudes[bin]);
      if (frame > 0 && level > before[bin]) {
        rise += level - before[bin];
      }
      before[bin] = level;
    }
    values[frame] = rise;
  });
  return { hop, lead: size / (2 * sampleRate), count, width: 1, values };
}

/** What a score would show in the frames of a recording, at one tempo. */
interface Written {
  /** Frames of the score that hold anything, with the seconds they are at. */
  rows: Int32Array;
  /** For each of those, what is expected there. */
  values: Float32Array;
  /** Seconds the score takes. */
  seconds: number;
}

/** The twelve notes the score sounds in every frame, each frame of length one. */
function notesWritten(notes: readonly WrittenNote[], bpm: number, hop: number): Written {
  const quarter = 60 / bpm;
  const seconds = notes.reduce((end, note) => Math.max(end, (note.start + note.length) * quarter), 0);
  const all = new Float32Array((Math.ceil(seconds / hop) + 1) * 12);
  for (const note of notes) {
    const from = Math.floor((note.start * quarter) / hop);
    const to = Math.max(from + 1, Math.floor(((note.start + note.length) * quarter) / hop));
    const pitch = ((note.pitch % 12) + 12) % 12;
    for (let frame = from; frame < to; frame++) {
      all[frame * 12 + pitch] += 1;
    }
  }
  const rows: number[] = [];
  for (let frame = 0; frame * 12 < all.length; frame++) {
    let energy = 0;
    for (let i = 0; i < 12; i++) {
      energy += all[frame * 12 + i] ** 2;
    }
    if (energy > 0) {
      const norm = Math.sqrt(energy);
      for (let i = 0; i < 12; i++) {
        all[frame * 12 + i] /= norm;
      }
      rows.push(frame);
    }
  }
  const values = new Float32Array(rows.length * 12);
  rows.forEach((frame, n) => values.set(all.subarray(frame * 12, frame * 12 + 12), n * 12));
  return { rows: Int32Array.from(rows), values, seconds };
}

/** The attacks of the score, one row each, weighted by how many notes are struck. */
function attacksWritten(notes: readonly WrittenNote[], bpm: number, hop: number): Written {
  const quarter = 60 / bpm;
  const struck = new Map<number, number>();
  let seconds = 0;
  for (const note of notes) {
    seconds = Math.max(seconds, (note.start + note.length) * quarter);
    if (note.struck) {
      const frame = Math.round((note.start * quarter) / hop);
      struck.set(frame, Math.min(3, (struck.get(frame) ?? 0) + 1));
    }
  }
  const rows = [...struck.keys()].sort((a, b) => a - b);
  return { rows: Int32Array.from(rows), values: Float32Array.from(rows, (frame) => struck.get(frame) ?? 0), seconds };
}

/**
 * How well the rows `from` to `to` of what is written fit what was heard,
 * with the score shifted by `shift` frames. Rows that fall outside the
 * recording count as not fitting at all.
 */
function fit(heard: Frames, written: Written, shift: number, from: number, to: number): number {
  const width = heard.width;
  let sum = 0;
  for (let n = from; n < to; n++) {
    const frame = written.rows[n] + shift;
    if (frame < 0 || frame >= heard.count) {
      continue;
    }
    const a = frame * width;
    const b = n * width;
    for (let i = 0; i < width; i++) {
      sum += heard.values[a + i] * written.values[b + i];
    }
  }
  return to > from ? sum / (to - from) : 0;
}

/** The shift between `least` and `most` frames that fits best, and how well every shift fits. */
function bestShift(
  heard: Frames,
  written: Written,
  least: number,
  most: number,
  from = 0,
  to = written.rows.length,
): { shift: number; fits: Float32Array } {
  const fits = new Float32Array(Math.max(0, most - least + 1));
  let best = 0;
  for (let shift = least; shift <= most; shift++) {
    fits[shift - least] = fit(heard, written, shift, from, to);
    if (fits[shift - least] > fits[best]) {
      best = shift - least;
    }
  }
  return { shift: least + best, fits };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length === 0 ? 0 : sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Places stretches of the score on their own, within `reach` frames of
 * `shift`. Returns by what share the times of the score have to grow for the
 * stretches to stay in place (the median of the slopes between any two, so
 * that one stretch gone astray does not count), and how far the worst lies
 * from where that puts it, in seconds.
 */
function stretches(heard: Frames, written: Written, shift: number, reach: number): { slope: number; scatter: number } {
  const count = Math.max(1, Math.min(MAX_STRETCHES, Math.floor(written.seconds / STRETCH)));
  if (count < 3 || written.rows.length < count * 4) {
    return { slope: 0, scatter: 0 };
  }
  const points: { at: number; lag: number }[] = [];
  for (let part = 0; part < count; part++) {
    const from = Math.floor((part * written.rows.length) / count);
    const to = Math.floor(((part + 1) * written.rows.length) / count);
    const placed = bestShift(heard, written, shift - reach, shift + reach, from, to);
    points.push({
      at: ((written.rows[from] + written.rows[to - 1]) / 2) * heard.hop,
      lag: (placed.shift - shift) * heard.hop,
    });
  }
  const slopes: number[] = [];
  for (let a = 0; a < points.length; a++) {
    for (let b = a + 1; b < points.length; b++) {
      slopes.push((points[b].lag - points[a].lag) / (points[b].at - points[a].at));
    }
  }
  const slope = median(slopes);
  const middle = median(points.map((point) => point.lag - slope * point.at));
  const scatter = Math.max(...points.map((point) => Math.abs(point.lag - slope * point.at - middle)));
  return { slope, scatter };
}

/**
 * Finds where the score lies in `audio`, a recording in one channel.
 *
 * `bpm` is the tempo the score gives. Returns null when the recording or
 * the score is too short to tell anything.
 */
export function align(
  audio: Float32Array,
  sampleRate: number,
  notes: readonly WrittenNote[],
  bpm: number,
): Alignment | null {
  const heardNotes = notesHeard(audio, sampleRate);
  if (heardNotes.count < 10 || notes.length < 4 || !(bpm > 0)) {
    return null;
  }

  // By the notes: anywhere the score may lie.
  let tempo = bpm;
  let written = notesWritten(notes, tempo, heardNotes.hop);
  const reach = Math.round(REACH / heardNotes.hop);
  const least = -reach - Math.max(0, Math.ceil(written.seconds / heardNotes.hop) - heardNotes.count);
  const most = Math.max(0, heardNotes.count - Math.ceil(written.seconds / heardNotes.hop)) + reach;
  const coarse = bestShift(heardNotes, written, least, most);
  const mean = coarse.fits.reduce((sum, value) => sum + value, 0) / coarse.fits.length;
  const spread = Math.sqrt(coarse.fits.reduce((sum, value) => sum + (value - mean) ** 2, 0) / coarse.fits.length);
  const standsOut = spread > 0 ? (coarse.fits[coarse.shift - least] - mean) / spread : 0;
  let shift = coarse.shift;
  const second = Math.round(1 / heardNotes.hop);
  let drifting = stretches(heardNotes, written, shift, second);
  if (Math.abs(drifting.slope) * written.seconds > 2 * heardNotes.hop) {
    // The stretches run away from each other: another tempo, then.
    tempo /= 1 + drifting.slope;
    written = notesWritten(notes, tempo, heardNotes.hop);
    shift = bestShift(heardNotes, written, shift - 2 * second, shift + 2 * second).shift;
    drifting = stretches(heardNotes, written, shift, second);
  }
  let offset = shift * heardNotes.hop + heardNotes.lead;

  // By the attacks: within a quarter of a beat of that, as a rhythm may
  // repeat every half beat.
  const heardAttacks = attacksHeard(audio, sampleRate);
  const quarterBeat = Math.max(1, Math.floor(60 / tempo / 4 / heardAttacks.hop));
  let drift = drifting.scatter;
  for (let round = 0; round < 2; round++) {
    const struck = attacksWritten(notes, tempo, heardAttacks.hop);
    if (struck.rows.length < 4) {
      break;
    }
    const near = Math.round((offset - heardAttacks.lead) / heardAttacks.hop);
    const fine = bestShift(heardAttacks, struck, near - quarterBeat, near + quarterBeat).shift;
    offset = fine * heardAttacks.hop + heardAttacks.lead;
    const stray = stretches(heardAttacks, struck, fine, quarterBeat);
    drift = stray.scatter;
    if (round > 0 || Math.abs(stray.slope) * struck.seconds <= 2 * heardAttacks.hop) {
      break;
    }
    tempo /= 1 + stray.slope;
  }
  // The attacks are only looked for close by. Stretches that lie further
  // off than that show by their notes alone.
  const reachSeconds = quarterBeat * heardAttacks.hop;
  // A tempo that would not move the end of the score by a hundredth of a
  // second is the tempo the score gives.
  const same = (Math.abs(tempo - bpm) / bpm) * written.seconds < SAME_TEMPO;
  return {
    bpm: same ? bpm : tempo,
    offset,
    drift: drifting.scatter > reachSeconds ? drifting.scatter : drift,
    standsOut,
  };
}
