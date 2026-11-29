/**
 * The notes of a pass laid out to scroll by: each on the line of its string,
 * at the time it is due. What draws them is on the practice screen; this
 * works out what there is to draw.
 */
import { midiToName } from "./dsp/notes";
import type { PassPlan } from "./plan";
import { type Step, TICKS_PER_QUARTER } from "./score";

/** The open strings of a guitar in standard tuning, from the first to the sixth. */
const STANDARD = [64, 59, 55, 50, 45, 40];

/** One note as it scrolls by. */
export interface LaneNote {
  /**
   * Which step of the pass it belongs to, counted from zero; -1 for a note
   * that the pass leaves out, which is shown but not asked for.
   */
  step: number;
  /** Seconds from the first bar of the pass at which it is due, and how long it sounds. */
  time: number;
  length: number;
  /** The line it is on: its string, counted from the highest. */
  string: number;
  /** What is written on it: the fret, or the name of the note where the score has no fret. */
  label: string;
  /** Whether it begins without a pluck: a hammer-on, a pull-off or a slide. */
  legato: boolean;
}

/**
 * Where a note may be played when the score does not say: on the string
 * that takes the lowest fret for it, in standard tuning.
 */
export function fingerOn(pitch: number): { string: number; fret: number } {
  let best = { string: STANDARD.length, fret: Math.max(0, pitch - STANDARD[STANDARD.length - 1]) };
  STANDARD.forEach((open, i) => {
    const fret = pitch - open;
    if (fret >= 0 && fret <= best.fret) {
      best = { string: i + 1, fret };
    }
  });
  return best;
}

/** How many lines a lane needs for these steps: six, or more for an instrument with more strings. */
export function laneStrings(steps: readonly Step[]): number {
  return steps.reduce((most, step) => Math.max(most, ...step.notes.map((note) => note.string)), STANDARD.length);
}

/**
 * The notes of a pass, in the order they are due. `steps` is every step
 * that the pass may ask for, as the plan counts them, and `bpm` its tempo.
 *
 * `left` are steps of the same bars that the pass leaves out, if it asks
 * for fewer than all. They come first, to be drawn beneath the others, and
 * `first` is the tick at which the first bar of the pass begins.
 */
export function laneNotes(
  steps: readonly Step[],
  plan: PassPlan,
  bpm: number,
  left: readonly Step[] = [],
  first = 0,
): LaneNote[] {
  const seconds = 60 / (bpm * TICKS_PER_QUARTER);
  const notes = (step: Step, at: number, time: number): LaneNote[] =>
    step.notes.map((note) => {
      const written = note.string > 0;
      return {
        step: at,
        time,
        length: step.ticks * seconds,
        string: written ? note.string : fingerOn(note.pitch).string,
        label: written ? String(note.fret) : midiToName(note.pitch),
        legato: step.legato,
      };
    });
  return [
    ...left.flatMap((step) => notes(step, -1, (step.tick - first) * seconds)),
    ...plan.steps.flatMap(({ index, offset }, at) => notes(steps[index], at, offset)),
  ];
}

/**
 * How many steps in a row were hit: up to the latest one that is decided,
 * and at best. A step that is not decided yet neither counts nor breaks a
 * row.
 */
export function streaks(outcomes: readonly ({ kind: string } | null)[]): { now: number; best: number } {
  let now = 0;
  let best = 0;
  for (const outcome of outcomes) {
    if (outcome === null) {
      continue;
    }
    now = outcome.kind === "miss" ? 0 : now + 1;
    best = Math.max(best, now);
  }
  return { now, best };
}
