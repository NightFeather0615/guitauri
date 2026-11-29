import { type BeatKind, beatKind } from "./metronome";
import type { BarInfo } from "./score";
import { TICKS_PER_QUARTER } from "./score";

/** A click of the metronome within a pass. */
export interface PlannedClick {
  /** Seconds from the beginning of the first bar; negative in the count-in. */
  offset: number;
  /** Whether it is the first beat of a bar. */
  accent: boolean;
  /** Which click it gets: the first of a bar, of a group within it, or any other. */
  kind: BeatKind;
}

/** One time through a range of bars at a fixed tempo. */
export interface PassPlan {
  /** Quarter notes per minute. */
  bpm: number;
  /** Seconds of count-in before the first bar: one bar's worth. */
  countIn: number;
  /** Seconds the bars take. */
  duration: number;
  clicks: PlannedClick[];
  /**
   * The steps that fall into the bars: their index in the list given, and
   * their time in seconds from the beginning of the first bar.
   */
  steps: { index: number; offset: number }[];
}

/**
 * Lays out the bars `from` to `to` (inclusive, counted from zero) at `bpm`.
 *
 * The tempo holds for the whole pass: tempo changes inside the score are
 * not followed.
 */
export function planPass(
  steps: readonly { tick: number; bar: number }[],
  bars: readonly BarInfo[],
  from: number,
  to: number,
  bpm: number,
): PassPlan {
  const range = bars.slice(from, to + 1);
  const first = range[0];
  const seconds = 60 / (bpm * TICKS_PER_QUARTER);
  const plan: PassPlan = { bpm, countIn: 0, duration: 0, clicks: [], steps: [] };
  if (first === undefined) {
    return plan;
  }
  // A full bar in the metre of the first one, even if that is a pick-up bar.
  plan.countIn = first.beats * first.beatTicks * seconds;
  for (let beat = 0; beat < first.beats; beat++) {
    plan.clicks.push({
      offset: beat * first.beatTicks * seconds - plan.countIn,
      accent: beat === 0,
      kind: beatKind(beat, first.beats),
    });
  }
  for (const bar of range) {
    for (let tick = 0; tick < bar.ticks; tick += bar.beatTicks) {
      plan.clicks.push({
        offset: (bar.tick - first.tick + tick) * seconds,
        accent: tick === 0,
        kind: beatKind(tick / bar.beatTicks, bar.beats),
      });
    }
  }
  const last = range[range.length - 1];
  plan.duration = (last.tick + last.ticks - first.tick) * seconds;
  steps.forEach((step, index) => {
    if (step.bar >= from && step.bar <= to) {
      plan.steps.push({ index, offset: (step.tick - first.tick) * seconds });
    }
  });
  return plan;
}

/** How a pass went. */
export interface PassSummary {
  steps: number;
  hits: number;
  /** Mean distance from the beat of the hits that have one, in seconds. */
  meanError: number | null;
  /** Mean of the same with its sign: positive when the playing drags. */
  bias: number | null;
}

/** Sums up the results of a pass. */
export function summarize(
  results: readonly ({ hit: boolean; error: number | null } | null)[],
): PassSummary {
  const errors = results
    .filter((result) => result?.hit && result.error !== null)
    .map((result) => result?.error as number);
  const mean = (values: number[]) =>
    values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
  return {
    steps: results.length,
    hits: results.filter((result) => result?.hit).length,
    meanError: mean(errors.map(Math.abs)),
    bias: mean(errors),
  };
}

/** Rules by which a looped passage speeds up. */
export interface SpeedRule {
  /** Share of steps that must be hit for the speed to go up. */
  passShare: number;
  /** Percentage points added to the speed after such a pass. */
  step: number;
  /** Speed in percent at which it stops going up. */
  ceiling: number;
}

export const DEFAULT_SPEED_RULE: SpeedRule = { passShare: 0.9, step: 5, ceiling: 100 };

/** The speed in percent for the pass after one that went as `summary` says. */
export function nextSpeed(speed: number, summary: PassSummary, rule: SpeedRule): number {
  if (summary.steps === 0 || summary.hits / summary.steps < rule.passShare) {
    return speed;
  }
  // A speed already past the ceiling is left alone.
  return Math.max(speed, Math.min(rule.ceiling, speed + rule.step));
}
