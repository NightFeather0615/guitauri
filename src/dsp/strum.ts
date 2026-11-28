import type { Frame } from "./analyzer";

/**
 * What the hand does at one place of a strumming pattern: a strum down or
 * up, a strum on muted strings, or nothing, while it passes over them.
 */
export type Stroke = "D" | "U" | "X" | "-";

/**
 * A strumming pattern: what to do at each place of one bar. The places
 * share the beats evenly, so eight places in four beats are eighth notes.
 */
export interface StrumPattern {
  strokes: Stroke[];
  /** Beats to the bar. */
  beats: number;
}

/** Most beats to a bar of a pattern, and most places to a beat. */
export const MAX_PATTERN_BEATS = 12;
export const MAX_PLACES_PER_BEAT = 4;

/**
 * Reads a pattern written as one character to a place: `D` and `U` for a
 * strum down and up, `X` for a strum on muted strings, `-` for none. With
 * four beats, `D-DU-UDU` is eight eighth notes. Returns undefined when the
 * places do not share the beats evenly, when there are more than four to a
 * beat, or when nothing is strummed at all.
 */
export function readPattern(written: string, beats: number): StrumPattern | undefined {
  const text = written.toUpperCase();
  if (
    !Number.isInteger(beats) ||
    beats < 1 ||
    beats > MAX_PATTERN_BEATS ||
    !/^[DUX-]+$/.test(text) ||
    text.length % beats !== 0 ||
    text.length / beats > MAX_PLACES_PER_BEAT ||
    !/[DUX]/.test(text)
  ) {
    return undefined;
  }
  return { strokes: [...text] as Stroke[], beats };
}

/** A pattern as it is written. */
export function patternText(pattern: StrumPattern): string {
  return pattern.strokes.join("");
}

/** Tunable parameters of {@link StrumDetector}. */
export interface StrumOptions {
  /**
   * How far the spectrum must rise in a hop for a strum to begin, as
   * {@link Frame} tells it. It is less than a single note's attack asks
   * for: a chord strummed again over itself brings less that is new.
   */
  rise: number;
  /**
   * How far it must rise over `span` hops taken together, if no hop alone
   * comes to `rise`: a soft strum that crosses the strings slowly.
   */
  sum: number;
  span: number;
  /**
   * How loud a strum must be, in dB under the loudest hop lately. A hand
   * that lands on the strings or slides along them makes a sound as well,
   * but far below a strum.
   */
  under: number;
  /**
   * Shortest time in seconds between two strums, counted from where the
   * earlier one last rose. A strum takes a while to cross the strings and
   * brings something new with each one it reaches: as long as it does, it
   * is one strum.
   */
  rest: number;
  /**
   * Time in seconds for which a strum that began is watched before it is
   * told. A slow strum touches a first string faintly before the hand
   * comes down on the rest: its time is where it rose most.
   */
  settle: number;
  /** Hops quieter than this level in dBFS begin no strum. */
  gateDb: number;
}

export const DEFAULT_STRUM_OPTIONS: StrumOptions = {
  rise: 0.3,
  sum: 0.6,
  span: 5,
  under: 20,
  rest: 0.11,
  settle: 0.045,
  gateDb: -55,
};

/** Time in seconds in which the memory of the loudest hop fades to half. */
const LOUDEST_HALF_LIFE = 3.7;

/**
 * Hops at the beginning of a stream in which no strum begins. The stream
 * itself begins there, which is a rise as well.
 */
const WARM_UP = 12;

/**
 * Hears strums, one after the other, while the strings of the strums
 * before still ring.
 *
 * A strum is where the spectrum rises, as a note's attack is, only that
 * less of a rise is asked for and that the hop must be loud next to the
 * strums before it. The numbers are set by recordings of a real guitar: a
 * measure that was made for synthesized strums, the power high up in the
 * spectrum, took the noises of the hands for strums there and let soft
 * strums pass.
 *
 * Which way the hand went is not heard, nor which chord: only that the
 * strings were struck, and when.
 */
export class StrumDetector {
  /** How far the spectrum rose in the last hops, the newest last. */
  private readonly rises: number[] = [];
  /** The level of the loudest hop lately, as power. */
  private loudest = 0;
  /** When the strum heard last rose last. */
  private last = -Infinity;
  /** A strum that began and is not told yet: where it rose most so far, and until when it is watched. */
  private pending: { time: number; rise: number; until: number } | null = null;
  private lastTime: number | null = null;
  private hops = 0;

  /**
   * A strum is told at most this long after the time it is told to have
   * begun at, in seconds. Who decides that no strum came has to wait as long.
   */
  readonly lag: number;

  constructor(private readonly options: StrumOptions = DEFAULT_STRUM_OPTIONS) {
    this.lag = options.settle + 0.025;
  }

  /**
   * Feeds one frame; returns the time a strum began at, or null. The time
   * lies up to {@link lag} before that of the frame.
   */
  push(frame: Frame): number | null {
    const o = this.options;
    const elapsed = this.lastTime === null ? 0 : frame.time - this.lastTime;
    this.lastTime = frame.time;
    const loud =
      frame.rmsDb >= o.gateDb && frame.rmsDb >= 10 * Math.log10(this.loudest + 1e-12) - o.under;
    this.loudest = Math.max(10 ** (frame.rmsDb / 10), this.loudest * 0.5 ** (elapsed / LOUDEST_HALF_LIFE));
    const rises = this.rises;
    rises.push(frame.flux);
    if (rises.length > o.span) {
      rises.shift();
    }
    let sum = 0;
    for (const rise of rises) {
      sum += rise;
    }
    // Taken together the hops count only where this one rises as well:
    // otherwise a strum would go on for as long as it is remembered.
    const rising = frame.flux >= o.rise || (sum >= o.sum && frame.flux >= o.rise / 2);
    if (++this.hops > WARM_UP && rising && loud) {
      // A strum that still rises is the one that began, not another.
      const began = frame.time - this.last >= o.rest;
      this.last = frame.time;
      if (began && this.pending === null) {
        this.pending = { time: frame.time, rise: frame.flux, until: frame.time + o.settle };
      } else if (this.pending !== null && frame.flux > this.pending.rise) {
        this.pending.time = frame.time;
        this.pending.rise = frame.flux;
      }
    }
    if (this.pending !== null && frame.time >= this.pending.until) {
      const { time } = this.pending;
      this.pending = null;
      return time;
    }
    return null;
  }
}

/**
 * How far from its time a strum may begin and still count, in seconds. It
 * is generous: a strum takes a few hundredths of a second to cross the
 * strings, and the beat is felt somewhere along the way.
 */
export const STRUM_TOLERANCE = 0.12;

/** A strum that the pattern asks for, as it went. */
export interface StrokeResult {
  /** Which place of the run it is at, counted from zero over all bars. */
  place: number;
  /** When it was due, in seconds on the clock of the frames. */
  time: number;
  /** Whether a strum fell into its window. */
  hit: boolean;
  /** How far from its time the strum began, in seconds; null for a miss. */
  error: number | null;
}

/**
 * Lays strums against the times a pattern asks for them at.
 *
 * A strum counts for the stroke whose window it falls into, each stroke
 * taking one strum: of two in a window, the one nearer to its time. A
 * strum that no stroke takes is one too many: the hand struck the strings
 * where it was to pass over them.
 */
export class StrumJudge {
  readonly results: StrokeResult[] = [];
  /** Times of the strums that no stroke took. */
  readonly extras: number[] = [];

  /** Index of the first stroke that is not decided yet. */
  private upcoming = 0;
  /** For each stroke from `upcoming` on that has a strum, when it began. */
  private readonly taken = new Map<number, number>();

  /**
   * `due` holds, in order, the place and time of every stroke that is to
   * sound; `tolerance` is how far from its time a strum may begin.
   */
  constructor(
    private readonly due: readonly { place: number; time: number }[],
    private readonly tolerance: number,
  ) {}

  /** The window of stroke `index`: its tolerance, or half the way to its neighbours if they are nearer. */
  private window(index: number): { start: number; end: number } {
    const { time } = this.due[index];
    const before = index === 0 ? Infinity : time - this.due[index - 1].time;
    const after = index === this.due.length - 1 ? Infinity : this.due[index + 1].time - time;
    return {
      start: time - Math.min(this.tolerance, before / 2),
      end: time + Math.min(this.tolerance, after / 2),
    };
  }

  /** Takes a strum that began at `time`. */
  strum(time: number): void {
    for (let i = this.upcoming; i < this.due.length; i++) {
      const { start, end } = this.window(i);
      if (time < start) {
        break;
      }
      if (time > end) {
        continue;
      }
      const other = this.taken.get(i);
      if (other === undefined) {
        this.taken.set(i, time);
        return;
      }
      // Of two strums on one stroke the nearer is the stroke. Otherwise a
      // sound a little early would take it, and the strum itself, on time,
      // would be the one too many.
      if (Math.abs(time - this.due[i].time) < Math.abs(other - this.due[i].time)) {
        this.taken.set(i, time);
        this.extras.push(other);
        return;
      }
    }
    this.extras.push(time);
  }

  /**
   * Decides every stroke whose window lies behind `now`, and returns those
   * that were decided by this call.
   */
  advance(now: number): StrokeResult[] {
    const decided: StrokeResult[] = [];
    while (this.upcoming < this.due.length && now > this.window(this.upcoming).end) {
      const began = this.taken.get(this.upcoming);
      const error = began === undefined ? null : began - this.due[this.upcoming].time;
      const result = { ...this.due[this.upcoming], hit: error !== null, error };
      this.taken.delete(this.upcoming);
      this.results.push(result);
      decided.push(result);
      this.upcoming++;
    }
    return decided;
  }

  /** Whether every stroke is decided. */
  get done(): boolean {
    return this.upcoming >= this.due.length;
  }
}

/** The places and times of the strokes that sound in `bars` bars of a pattern beginning at `start`. */
export function layOut(
  pattern: StrumPattern,
  bpm: number,
  bars: number,
  start: number,
): { place: number; time: number }[] {
  const each = (60 / bpm) * (pattern.beats / pattern.strokes.length);
  const due: { place: number; time: number }[] = [];
  for (let place = 0; place < bars * pattern.strokes.length; place++) {
    if (pattern.strokes[place % pattern.strokes.length] !== "-") {
      due.push({ place, time: start + place * each });
    }
  }
  return due;
}
