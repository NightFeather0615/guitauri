import type { Frame } from "./analyzer";
import type { SpectralPeaks } from "./chroma";
import {
  CHORD_WINDOW,
  frequencyOf,
  Hearing,
  isPartialOf,
  peakAt,
  PLUCK_SHARE,
  StepVerifier,
  type Target,
  type VerifierOptions,
} from "./verifier";

/**
 * A chord to listen for: the notes of each way to finger it, the usual one
 * first. Most chords have one.
 */
export type Voicings = readonly Target[];

/** Two chords, compiled for telling one from the other. */
export interface ChordPair {
  /**
   * For each of the two chords, the fundamentals of its notes: those that
   * every way to finger it has.
   */
  notes: [number[], number[]];
  /**
   * For each of the two chords, the fundamentals that give it away: those of
   * its notes that the other chord lacks, and that no note of the other
   * chord has as an overtone. Whichever way the two are fingered.
   */
  marks: [number[], number[]];
}

export function compilePair(a: Voicings, b: Voicings): ChordPair {
  /** The notes that every voicing has. */
  const shared = (voicings: Voicings) =>
    [...new Set(voicings[0]?.pitches ?? [])].filter((pitch) =>
      voicings.every((voicing) => voicing.pitches.includes(pitch)),
    );
  /** The notes that any voicing has. */
  const all = (voicings: Voicings) => [...new Set(voicings.flatMap((voicing) => [...voicing.pitches]))];
  const marksOf = (own: readonly number[], other: readonly number[]) =>
    own
      .filter((pitch) => !other.includes(pitch))
      .map(frequencyOf)
      // Compiled without knowing the bin spacing; 40 cents decides here.
      .filter((frequency) => !other.some((pitch) => isPartialOf(frequency, frequencyOf(pitch), 0)));
  return {
    notes: [shared(a).map(frequencyOf), shared(b).map(frequencyOf)],
    marks: [marksOf(shared(a), all(b)), marksOf(shared(b), all(a))],
  };
}

/** Whether the two chords of a pair differ in a way that can be heard. */
export function tellable(pair: ChordPair): boolean {
  return pair.marks[0].length > 0 || pair.marks[1].length > 0;
}

/**
 * How strongly a chord's marks must sound, on average and relative to the
 * strongest spectral peak, for the chord to be heard.
 */
const MARK_SHARE = 0.05;

/** How far the marks of one chord must outweigh those of the other. */
const MARK_LEAD = 2;

/**
 * How strongly the notes at `frequencies` sound: the mean of their strengths
 * relative to the strongest spectral peak.
 */
function weigh(peaks: SpectralPeaks, frequencies: readonly number[]): number {
  let strongest = 0;
  for (const amplitude of peaks.amplitudes) {
    strongest = Math.max(strongest, amplitude);
  }
  if (strongest <= 0 || frequencies.length === 0) {
    return 0;
  }
  return frequencies.reduce((sum, f) => sum + peakAt(peaks, f), 0) / frequencies.length / strongest;
}

/** For each chord of the pair, how strongly its marks sound. */
export function weighPair(peaks: SpectralPeaks, pair: ChordPair): [number, number] {
  return [weigh(peaks, pair.marks[0]), weigh(peaks, pair.marks[1])];
}

/**
 * Tells which chord of a pair the spectrum shows, 0 or 1, or null when it
 * shows neither clearly.
 *
 * This asks far less than verifying a chord: the marks of one chord must
 * sound and those of the other must not. A string that is muted or buzzes
 * does not matter as long as the chord is the one meant. Nor is this a check
 * that the chord is one of the two: a third chord is taken for the one it
 * shares more notes with.
 */
export function tellApart(peaks: SpectralPeaks, pair: ChordPair): 0 | 1 | null {
  const weights = weighPair(peaks, pair);
  for (const one of [0, 1] as const) {
    const other = one === 0 ? 1 : 0;
    if (pair.marks[one].length === 0) {
      // Nothing gives this chord away but its own notes sounding while the
      // marks of the other are silent.
      if (
        pair.marks[other].length > 0 &&
        weights[other] < MARK_SHARE / MARK_LEAD &&
        weigh(peaks, pair.notes[one]) >= MARK_SHARE
      ) {
        return one;
      }
    } else if (weights[one] >= MARK_SHARE && weights[one] >= MARK_LEAD * weights[other]) {
      return one;
    }
  }
  return null;
}

/** One strum that was told to be a chord of the pair. */
export interface ChangeEvent {
  /** Time in seconds at which the strum was judged. */
  time: number;
  /** Time in seconds at which the strum began. */
  strum: number;
  /** Which chord of the pair it was. */
  chord: 0 | 1;
  /** Whether it was the chord that was due, and so counts as a change. */
  counted: boolean;
}

export interface ChangeOptions {
  /**
   * Whether a chord must be verified note by note to count. Otherwise it is
   * enough that it can be told from the other chord of the pair.
   */
  strict: boolean;
}

/**
 * Time in seconds after a strum begins before it is told apart. The
 * spectrum covers the last 171 ms; until it lies behind the attack, it also
 * shows the chord before and the blur of the attack. On the recordings in
 * `test/fixtures`, strums began to be taken for the other chord at 0.12 s.
 */
const SETTLE = 0.18;

/**
 * Shortest time in seconds between two changes. A slow strum can begin
 * twice for the detector, and must not count twice if its halves are judged
 * apart.
 */
const SHORTEST_CHANGE = 0.3;

/**
 * Rise of the level in dB that marks the beginning of a strum as an attack
 * does. A strum over strings that still ring from the chord before often
 * shows no attack: its strings come in one by one, each adding little to
 * what sounds already.
 *
 * The level of the last {@link SWELL_RECENT} hops is compared with that of
 * the {@link SWELL_EARLIER} hops before them. Single hops say little: they
 * are about as long as one period of the lowest strings, so their level
 * goes up and down with the phase.
 */
const SWELL_DB = 4;
const SWELL_RECENT = 3;
const SWELL_EARLIER = 6;

/** Time in seconds after a strum began during which a swell is part of it. */
const SWELL_HOLD = 0.15;

/**
 * Counts changes between two chords that are strummed in turn.
 *
 * Every strum is judged as one of the two chords or as neither. The count
 * goes up when a strum is the chord that is due; then the other one is due.
 * Either chord may come first. Strumming one chord again changes nothing.
 *
 * It only consumes {@link Frame}s, so it runs the same on live audio and on
 * recordings.
 */
export class ChangeCounter {
  /** Chords arrived at so far. */
  count = 0;
  /** The chord that is due, or null before the first one. */
  due: 0 | 1 | null = null;
  /** Strums heard so far, whatever they were. */
  strums = 0;
  readonly events: ChangeEvent[] = [];
  /** Whether chords are verified note by note. */
  readonly strict: boolean;

  private readonly pair: ChordPair;
  private readonly hearing = new Hearing();
  /** For each chord, a verifier for every way to finger it. */
  private readonly verifiers: [StepVerifier[], StepVerifier[]];
  /** Power of the last hops, oldest first. */
  private readonly powers: number[] = [];
  private strumAt: number | null = null;
  /** The beginning of the strum that the latest event was judged on. */
  private judged: number | null = null;
  private lastChange = -Infinity;
  private leaning: 0 | 1 | null = null;
  private run = 0;

  constructor(
    a: Voicings,
    b: Voicings,
    private readonly options: VerifierOptions,
    change: Partial<ChangeOptions> = {},
  ) {
    this.pair = compilePair(a, b);
    // Chords that cannot be told apart by their marks are verified in full.
    this.strict = (change.strict ?? false) || !tellable(this.pair);
    const verifiersOf = (voicings: Voicings) =>
      voicings.map((voicing) => {
        const verifier = new StepVerifier(options, this.hearing);
        verifier.setTarget(voicing);
        return verifier;
      });
    this.verifiers = [verifiersOf(a), verifiersOf(b)];
  }

  /** Feeds one frame; returns an event when a strum has been judged. */
  push(frame: Frame): ChangeEvent | null {
    this.hearing.update(frame);
    const audible = frame.rmsDb >= this.options.gateDb;
    const swell = this.swells(frame);
    // Verifying note by note needs the attack itself.
    if (audible && (frame.onset || (swell && !this.strict))) {
      if (this.strumAt === null || frame.time - this.strumAt >= SWELL_HOLD) {
        this.strums++;
      }
      this.strumAt = frame.time;
      this.leaning = null;
      this.run = 0;
    }
    const heard = this.strict ? this.verify(frame) : this.tell(frame);
    if (heard === null || this.strumAt === null || this.strumAt === this.judged) {
      return null;
    }
    this.judged = this.strumAt;
    const counted =
      (this.due === null || this.due === heard) && frame.time - this.lastChange >= SHORTEST_CHANGE;
    if (counted) {
      this.count++;
      this.due = heard === 0 ? 1 : 0;
      this.lastChange = frame.time;
    }
    const event = { time: frame.time, strum: this.strumAt, chord: heard, counted };
    this.events.push(event);
    return event;
  }

  /** Whether the level has just risen as at the beginning of a strum. */
  private swells(frame: Frame): boolean {
    const powers = this.powers;
    powers.push(10 ** (frame.rmsDb / 10));
    if (powers.length > SWELL_RECENT + SWELL_EARLIER) {
      powers.shift();
    }
    if (
      powers.length < SWELL_RECENT + SWELL_EARLIER ||
      (this.strumAt !== null && frame.time - this.strumAt < SWELL_HOLD)
    ) {
      return false;
    }
    const mean = (from: number, to: number) =>
      powers.slice(from, to).reduce((sum, power) => sum + power, 0) / (to - from);
    return mean(SWELL_EARLIER, powers.length) >= 10 ** (SWELL_DB / 10) * mean(0, SWELL_EARLIER);
  }

  /**
   * Strict judging: the chord that a verifier accepts, note by note, in any
   * of the ways to finger it.
   */
  private verify(frame: Frame): 0 | 1 | null {
    // A chord can pass for the other note by note: D over F sharp for D,
    // whose verifier lets a lower string pass that sounds a note of the
    // chord. The marks then say which of the two it is.
    const shown = tellApart(frame.peaks, this.pair);
    let heard: 0 | 1 | null = null;
    for (const one of [0, 1] as const) {
      // Every verifier takes in every frame, also once the chord is heard.
      for (const verifier of this.verifiers[one]) {
        if (verifier.push(frame) && heard === null && (shown === null || shown === one)) {
          heard = one;
        }
      }
    }
    return heard;
  }

  /** Loose judging: the chord whose marks a strum shows, once it settled. */
  private tell(frame: Frame): 0 | 1 | null {
    if (this.strumAt === null || this.strumAt === this.judged) {
      return null;
    }
    const since = frame.time - this.strumAt;
    if (
      since < SETTLE ||
      since > CHORD_WINDOW ||
      frame.rmsDb < this.options.gateDb ||
      // Fingers landing on the strings or leaving them sound notes as well,
      // but far more quietly than a strum.
      10 ** (frame.rmsDb / 20) < PLUCK_SHARE * this.hearing.loudestLevel
    ) {
      return null;
    }
    const shown = tellApart(frame.peaks, this.pair);
    if (shown === null || shown !== this.leaning) {
      this.leaning = shown;
      this.run = shown === null ? 0 : 1;
    } else {
      this.run++;
    }
    return this.run >= this.options.stableFrames ? shown : null;
  }
}
