import type { Frame } from "./analyzer";
import {
  type MatchKind,
  type NoteEvidence,
  type PeakSnapshot,
  StepVerifier,
  type Target,
  type VerifierOptions,
} from "./verifier";

/** The outcome of one accepted step. */
export interface StepResult {
  index: number;
  /** Time in seconds at which the step was accepted. */
  acceptedAt: number;
  /** Time in seconds from the step becoming current to its acceptance. */
  waited: number;
  /**
   * Time in seconds from the last attack to acceptance, or null when the
   * step was accepted without an attack (legato).
   */
  latency: number | null;
  /** Attacks heard while the step was current; more than one means retries. */
  onsets: number;
  /** The kind of evidence the step was accepted on. */
  via: MatchKind;
  /** Level in dBFS of the hop on which the step was accepted. */
  levelDb: number;
}

/**
 * Wait mode: steps are accepted in order, each as soon as it is heard.
 *
 * It only consumes {@link Frame}s, so it runs the same on live audio and on
 * recordings.
 */
export class WaitModeSession {
  readonly results: StepResult[] = [];
  private readonly verifier: StepVerifier;
  private index = 0;
  private stepStart: number | null = null;

  constructor(
    private readonly targets: readonly Target[],
    options: VerifierOptions,
  ) {
    this.verifier = new StepVerifier(options);
    this.verifier.setTarget(targets[0] ?? null);
  }

  /** Index of the step that is waiting to be played. */
  get currentIndex(): number {
    return this.index;
  }

  get done(): boolean {
    return this.index >= this.targets.length;
  }

  /** Attacks heard so far for the current step. */
  get currentOnsets(): number {
    return this.verifier.onsets;
  }

  /** What the notes of the current chord step are measured against. */
  get chordReference(): number {
    return this.verifier.chordReference;
  }

  /** The spectral peaks from before the latest attack, for chord steps. */
  get chordBefore(): PeakSnapshot | null {
    return this.verifier.chordBefore;
  }

  /** Spectral evidence for the current single-note step, for display. */
  get noteEvidence(): NoteEvidence | null {
    return this.verifier.noteEvidence;
  }

  /** Feeds one frame; returns a result when it completes a step. */
  push(frame: Frame): StepResult | null {
    if (this.done) {
      return null;
    }
    this.stepStart ??= frame.time;
    if (!this.verifier.push(frame)) {
      return null;
    }
    const lastOnset = this.verifier.lastOnsetTime;
    const result: StepResult = {
      index: this.index,
      acceptedAt: frame.time,
      waited: frame.time - this.stepStart,
      latency: lastOnset === null ? null : frame.time - lastOnset,
      onsets: this.verifier.onsets,
      via: this.verifier.matchedBy ?? "pitch",
      levelDb: frame.rmsDb,
    };
    this.results.push(result);
    this.index++;
    this.stepStart = frame.time;
    this.verifier.setTarget(this.targets[this.index] ?? null);
    return result;
  }
}
