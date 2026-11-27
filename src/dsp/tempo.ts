import type { Frame } from "./analyzer";
import {
  Hearing,
  type MatchKind,
  StepVerifier,
  type Target,
  type VerifierOptions,
} from "./verifier";

/** A target with the time at which it is to be played. */
export interface TimedTarget extends Target {
  /**
   * Time in seconds at which the attack is expected to be detected, on the
   * clock of the frames.
   */
  time: number;
}

/** Thresholds of {@link TempoSession}. */
export interface TempoOptions {
  /**
   * How far from its time a note may begin and still count, in seconds.
   * Between notes closer together than twice this, the boundary lies halfway.
   */
  tolerance: number;
}

export const DEFAULT_TEMPO_OPTIONS: TempoOptions = {
  tolerance: 0.15,
};

/** The outcome of one step played in time. */
export interface TimedResult {
  index: number;
  /** Whether the expected notes began within their window. */
  hit: boolean;
  /**
   * Time in seconds from the expected attack to the one heard; positive is
   * late. Null for a miss, and for a note that began without an attack.
   */
  error: number | null;
  /**
   * Whether an attack fell into the window. A miss with one was a wrong
   * note or a bad chord; a miss without one was not played, or far off.
   */
  heard: boolean;
  /** The kind of evidence a hit was accepted on. */
  via: MatchKind | null;
  /** Time in seconds at which the step was decided. */
  decidedAt: number;
}

/** Time in seconds before its window from which a step is listened for. */
const LEAD = 0.3;

/**
 * Time in seconds after its window for which a step is still judged. A chord
 * struck at the end of its window takes this long to verify.
 */
const TAIL = 0.45;

/**
 * Time in seconds by which a note without an attack is noticed after it
 * began, roughly: it has to grow in the spectrum first.
 */
const LEGATO_LAG = 0.1;

interface Listener {
  index: number;
  verifier: StepVerifier;
  /** The window in which the attack counts. */
  start: number;
  end: number;
  heard: boolean;
}

/**
 * Tempo mode: every step has its time, and is judged on whether the right
 * notes began close to it.
 *
 * Each step gets a verifier of its own, which listens from shortly before
 * the step's window until it is decided. So a note is still being verified
 * while the next one is already listened for.
 */
export class TempoSession {
  /** The outcome of each step, or null while it is undecided. */
  readonly results: (TimedResult | null)[];

  private readonly tempo: TempoOptions;
  private readonly hearing = new Hearing();
  private readonly listeners: Listener[] = [];
  private upcoming = 0;
  private decided = 0;

  constructor(
    private readonly steps: readonly TimedTarget[],
    private readonly options: VerifierOptions,
    tempo: Partial<TempoOptions> = {},
  ) {
    this.tempo = { ...DEFAULT_TEMPO_OPTIONS, ...tempo };
    this.results = steps.map(() => null);
  }

  get done(): boolean {
    return this.decided >= this.steps.length;
  }

  /** The window around the time of step `index` in which its attack counts. */
  window(index: number): { start: number; end: number } {
    const { time } = this.steps[index];
    const before = index > 0 ? time - this.steps[index - 1].time : Infinity;
    const after =
      index + 1 < this.steps.length ? this.steps[index + 1].time - time : Infinity;
    return {
      start: time - Math.min(this.tempo.tolerance, before / 2),
      end: time + Math.min(this.tempo.tolerance, after / 2),
    };
  }

  /** Feeds one frame; returns the steps it decides. */
  push(frame: Frame): TimedResult[] {
    this.hearing.update(frame);
    while (this.upcoming < this.steps.length) {
      const { start, end } = this.window(this.upcoming);
      if (frame.time < start - LEAD) {
        break;
      }
      const verifier = new StepVerifier(this.options, this.hearing);
      verifier.setTarget(this.steps[this.upcoming]);
      this.listeners.push({ index: this.upcoming, verifier, start, end, heard: false });
      this.upcoming++;
    }

    const decided: TimedResult[] = [];
    const attack = frame.onset && frame.rmsDb >= this.options.gateDb;
    for (const listener of [...this.listeners]) {
      const { verifier, start, end } = listener;
      const step = this.steps[listener.index];
      if (attack && frame.time >= start && frame.time <= end) {
        listener.heard = true;
      }
      let result: TimedResult | null = null;
      if (verifier.push(frame)) {
        const via = verifier.matchedBy;
        const onset = verifier.lastOnsetTime;
        // A hammered note may be recognized by its pitch while the pluck of
        // the note before still counts as its attack. That pluck is not when
        // it began.
        const attacked =
          via !== "legato" && onset !== null && !(step.legato && onset < start);
        const began = attacked ? (onset as number) : frame.time - LEGATO_LAG;
        // Without an attack the beginning is only known roughly.
        const slack = attacked ? 0 : LEGATO_LAG;
        if (began >= start - slack && began <= end + slack) {
          result = {
            index: listener.index,
            hit: true,
            error: attacked ? began - step.time : null,
            heard: listener.heard,
            via,
            decidedAt: frame.time,
          };
        } else {
          // The notes sounded outside the window: the same notes of the step
          // before, or played far too early or late. Listen afresh.
          verifier.setTarget(step);
        }
      }
      // Without an attack in the window there is nothing left to verify,
      // unless the notes may begin without one.
      const waitUntil = listener.heard || step.legato ? end + TAIL : end;
      if (result === null && frame.time > waitUntil) {
        result = {
          index: listener.index,
          hit: false,
          error: null,
          heard: listener.heard,
          via: null,
          decidedAt: frame.time,
        };
      }
      if (result !== null) {
        this.results[listener.index] = result;
        this.listeners.splice(this.listeners.indexOf(listener), 1);
        this.decided++;
        decided.push(result);
      }
    }
    return decided;
  }
}
