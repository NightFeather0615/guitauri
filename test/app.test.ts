/** The parts of the app that do not touch the page: settings, history, plan. */
import { describe, expect, test } from "vitest";
import {
  bestSpeed,
  minutesOn,
  type PassRecord,
  type SessionRecord,
  streak,
  weakBars,
  weekMinutes,
} from "../src/app/history";
import { judgingFor } from "../src/app/settings";
import { planToday } from "../src/app/today";
import { DEFAULT_VERIFIER_OPTIONS } from "../src/dsp/verifier";

/** Noon on a day of November 2026; the 28th is a Saturday. */
const noon = (day: number) => new Date(2026, 10, day, 12).getTime();

const pass = (speed: number, hits: number, steps = 16, bars: PassRecord["bars"] = []): PassRecord => ({
  speed,
  bpm: speed * 0.6,
  steps,
  hits,
  meanError: 30,
  bias: 10,
  bars,
  errors: [],
});

const session = (
  source: string,
  day: number,
  minutes: number,
  passes: PassRecord[] = [],
  wait: Partial<SessionRecord> = {},
): SessionRecord => ({
  source,
  name: source,
  mode: passes.length > 0 ? "tempo" : "wait",
  startedAt: noon(day),
  seconds: minutes * 60,
  passes,
  steps: 12,
  done: 12,
  retried: 0,
  ...wait,
});

describe("judging", () => {
  test("the standard strictness is what the detector was tuned at", () => {
    expect(judgingFor("standard").options).toEqual(DEFAULT_VERIFIER_OPTIONS);
    expect(judgingFor("standard").tolerance).toBe(0.15);
  });

  test("strictness moves the tolerances the right way", () => {
    const loose = judgingFor("loose");
    const strict = judgingFor("strict");
    expect(loose.tolerance).toBeGreaterThan(strict.tolerance);
    expect(loose.options.toleranceCents).toBeGreaterThan(strict.options.toleranceCents);
    expect(loose.options.chordMinEvidence).toBeLessThan(strict.options.chordMinEvidence);
    // A wrong note in place of an octave double began to pass at 0.14.
    expect(loose.options.chordMaxForeign).toBeLessThan(0.14);
  });

  test("thresholds set by hand win over the strictness", () => {
    expect(judgingFor("strict", { toleranceCents: 80 }).options.toleranceCents).toBe(80);
  });
});

describe("history", () => {
  const records = [
    session("open-strings", 23, 10),
    session("open-strings", 25, 18),
    session("c-major-scale", 26, 15, [pass(60, 16), pass(65, 13)]),
    session("c-major-scale", 27, 12, [pass(65, 15), pass(70, 16), pass(75, 10)]),
    session("open-strings", 27, 8),
    session("open-strings", 28, 5),
  ];

  test("minutes are summed per day", () => {
    expect(minutesOn(records, noon(27))).toBe(20);
    expect(minutesOn(records, noon(24))).toBe(0);
  });

  test("the week runs from Monday, and the streak back from today", () => {
    expect(weekMinutes(records, noon(28))).toEqual([10, 0, 18, 15, 20, 5, 0]);
    expect(streak(records, noon(28))).toBe(4);
    // Nothing yet on the 29th: the row still stands until that day is over.
    expect(streak(records, noon(29))).toBe(4);
    expect(streak(records, noon(30))).toBe(0);
  });

  test("the best speed is the fastest pass that hit nine in ten", () => {
    expect(bestSpeed(records, "c-major-scale")).toBe(70);
    expect(bestSpeed(records, "open-strings")).toBeNull();
  });

  test("weak bars are those that are often missed", () => {
    const withBars = [
      session("c-major-scale", 27, 5, [
        pass(70, 13, 16, [[1, 4, 4], [2, 4, 4], [3, 2, 4], [4, 3, 4]]),
        pass(70, 13, 16, [[1, 4, 4], [2, 4, 4], [3, 1, 4], [4, 4, 4]]),
      ]),
    ];
    expect(weakBars(withBars, noon(28))).toEqual([
      { source: "c-major-scale", name: "c-major-scale", bar: 3, hits: 3, steps: 8 },
    ]);
    // Too long ago to say anything about now.
    expect(weakBars(withBars, noon(28) + 20 * 86400000)).toEqual([]);
  });
});

describe("the plan for a day", () => {
  test("a beginner warms up and meets the first two exercises in wait mode", () => {
    const plan = planToday([], noon(28));
    expect(plan.map((item) => [item.source, item.mode])).toEqual([
      ["open-strings", "wait"],
      ["c-major-scale", "wait"],
      ["low-chromatic", "wait"],
    ]);
    expect(plan.every((item) => !item.done)).toBe(true);
  });

  test("an exercise that was met is taken up at its best speed", () => {
    const records = [
      session("c-major-scale", 26, 10, [pass(60, 16), pass(65, 15), pass(70, 12)]),
      session("low-chromatic", 26, 5),
    ];
    const plan = planToday(records, noon(28));
    expect(plan[1]).toMatchObject({ source: "c-major-scale", mode: "tempo", speed: 65, loop: true });
    expect(plan[2]).toMatchObject({ source: "low-chromatic", mode: "tempo", speed: 60 });
  });

  test("a mastered exercise makes way for the next", () => {
    const records = [session("c-major-scale", 26, 10, [pass(100, 16)])];
    expect(planToday(records, noon(28)).map((item) => item.source)).toEqual([
      "open-strings",
      "low-chromatic",
      "repeated-notes",
    ]);
  });

  test("what was practised today is ticked off, and the plan stays put", () => {
    const records = [
      session("c-major-scale", 26, 10, [pass(95, 16)]),
      session("open-strings", 28, 2),
      session("c-major-scale", 28, 6, [pass(95, 15), pass(100, 16)]),
    ];
    const plan = planToday(records, noon(28));
    expect(plan.map((item) => item.source)).toEqual(["open-strings", "c-major-scale", "low-chromatic"]);
    expect(plan.map((item) => item.done)).toEqual([true, true, false]);
    expect(plan[0].result).toBe("完成");
    expect(plan[1].result).toBe("到 100%");
  });
});
