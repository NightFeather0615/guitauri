import type { PitchEstimate } from "./yin";

/** Open strings in standard tuning as MIDI notes, sixth string first. */
export const STANDARD_TUNING: readonly number[] = [40, 45, 50, 55, 59, 64];

/** How far a string is from its pitch. */
export interface TunerReading {
  /** Index into the tuning of the string being tuned. */
  string: number;
  /** Deviation from that string's pitch in cents; negative is flat. */
  cents: number;
}

/** What a tuner needs from a hop of audio. */
export interface TunerFrame {
  time: number;
  rmsDb: number;
  pitch: PitchEstimate | null;
}

/** Tunable parameters of {@link Tuner}. */
export interface TunerOptions {
  /** Minimum periodicity for a pitch to count. */
  minClarity: number;
  /** Hops quieter than this level in dBFS are ignored. */
  gateDb: number;
  /** Time in seconds over which pitches are pooled. */
  window: number;
  /** Time in seconds for which the last reading stays up after the sound. */
  hold: number;
}

export const DEFAULT_TUNER_OPTIONS: TunerOptions = {
  minClarity: 0.85,
  gateDb: -60,
  window: 0.3,
  hold: 1.5,
};

/**
 * Tells how far a single ringing string is from its pitch.
 *
 * It takes the median of the pitches heard over a short window. The attack
 * of a pluck is sharp by a few cents and the pitch detector now and then
 * jumps an octave; the median ignores both.
 */
export class Tuner {
  /** Index of the string to tune, or null to pick the nearest one. */
  locked: number | null = null;

  private readonly options: TunerOptions;
  private readings: { time: number; midi: number }[] = [];

  constructor(
    private readonly tuning: readonly number[] = STANDARD_TUNING,
    options: Partial<TunerOptions> = {},
  ) {
    this.options = { ...DEFAULT_TUNER_OPTIONS, ...options };
  }

  /** Forgets what was heard. */
  reset(): void {
    this.readings = [];
  }

  /** Feeds one hop of audio. */
  push(frame: TunerFrame): void {
    const pitch = frame.pitch;
    if (
      pitch !== null &&
      pitch.clarity >= this.options.minClarity &&
      frame.rmsDb >= this.options.gateDb
    ) {
      this.readings.push({ time: frame.time, midi: pitch.midi });
    }
    const latest = this.readings.at(-1);
    if (latest !== undefined) {
      this.readings = this.readings.filter(
        (reading) => reading.time > latest.time - this.options.window,
      );
    }
  }

  /** The reading at `time`, or null when nothing has sounded lately. */
  read(time: number): TunerReading | null {
    const latest = this.readings.at(-1);
    if (latest === undefined || time - latest.time > this.options.hold) {
      return null;
    }
    const sorted = this.readings.map((reading) => reading.midi).sort((a, b) => a - b);
    const midi = sorted[Math.floor(sorted.length / 2)];
    let string = this.locked;
    if (string === null) {
      string = 0;
      for (let i = 1; i < this.tuning.length; i++) {
        if (Math.abs(midi - this.tuning[i]) < Math.abs(midi - this.tuning[string])) {
          string = i;
        }
      }
    }
    return { string, cents: (midi - this.tuning[string]) * 100 };
  }
}

/**
 * Follows a guitar being tuned, string by string, until every string is in
 * tune: within `cents` of its pitch for {@link TUNED_FOR} seconds on end.
 * A string that was in tune stays ticked off, whatever is heard of it later.
 */
export class TuningCheck {
  /** For each string, whether it was heard in tune. */
  readonly tuned: boolean[];

  /** The string that is being held in tune, and since when. */
  private holding: { string: number; since: number } | null = null;

  constructor(
    readonly cents: number,
    strings = STANDARD_TUNING.length,
  ) {
    this.tuned = Array.from({ length: strings }, () => false);
  }

  /** Takes what the tuner reads at `time`. Returns the string that has just been found in tune, or null. */
  push(time: number, reading: TunerReading | null): number | null {
    if (reading === null || Math.abs(reading.cents) > this.cents) {
      this.holding = null;
      return null;
    }
    if (this.holding?.string !== reading.string) {
      this.holding = { string: reading.string, since: time };
    }
    if (time - this.holding.since >= TUNED_FOR && !this.tuned[reading.string]) {
      this.tuned[reading.string] = true;
      return reading.string;
    }
    return null;
  }

  get done(): boolean {
    return this.tuned.every((one) => one);
  }
}

/** Time in seconds a string has to stay within reach of its pitch to count as in tune. */
export const TUNED_FOR = 0.6;
