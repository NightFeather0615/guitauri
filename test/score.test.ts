import * as alphaTab from "@coderline/alphatab";
import { describe, expect, test } from "vitest";
import { compileTarget } from "../src/dsp/verifier";
import { EXERCISES } from "../src/exercises";
import { DEFAULT_SPEED_RULE, nextSpeed, planPass, summarize } from "../src/plan";
import { barsOf, extractSteps } from "../src/score";
import { pitchesOf, SHAPES } from "./synth";

function parse(tex: string): alphaTab.model.Score {
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(tex, new alphaTab.Settings());
  return importer.readScore();
}

const exercise = (id: string) => {
  const found = EXERCISES.find((e) => e.id === id);
  if (found === undefined) {
    throw new Error(`No exercise ${id}`);
  }
  return extractSteps(parse(found.tex), 0);
};

describe("built-in exercises", () => {
  test.each(EXERCISES)("$id parses and has steps", ({ tex }) => {
    expect(extractSteps(parse(tex), 0).length).toBeGreaterThan(0);
  });

  test("open strings map to the standard tuning", () => {
    const steps = exercise("open-strings");
    expect(steps.slice(0, 6).map((s) => s.pitches)).toEqual([[40], [45], [50], [55], [59], [64]]);
    expect([steps[0].label, steps[0].position]).toEqual(["E2", { string: 6, fret: 0 }]);
    expect([steps[5].label, steps[5].position]).toEqual(["E4", { string: 1, fret: 0 }]);
  });

  test("the scale is C major", () => {
    const steps = exercise("c-major-scale");
    expect(steps.slice(0, 8).map((s) => s.pitches[0])).toEqual([48, 50, 52, 53, 55, 57, 59, 60]);
  });

  test("chords match the shapes used by the detector tests", () => {
    const steps = exercise("open-chords");
    const names = ["Em", "G", "C", "D", "Am", "E", "A", "Dm"];
    expect(steps.map((s) => s.pitches)).toEqual(names.map((n) => pitchesOf(SHAPES[n])));
  });

  test("hammered notes are still steps", () => {
    const steps = exercise("legato");
    expect(steps.slice(0, 4).map((s) => s.pitches[0])).toEqual([55, 57, 57, 55]);
    // Plucked, hammered on, plucked, pulled off.
    expect(steps.slice(0, 4).map((s) => s.legato)).toEqual([false, true, false, true]);
  });
});

describe("rests, ties and dead notes", () => {
  test("are not steps", () => {
    const steps = extractSteps(parse(":4 0.6 -.6 r x.5 | 3.6 r r r"), 0);
    expect(steps.map((s) => s.pitches)).toEqual([[40], [43]]);
  });
});

describe("timing", () => {
  // Three bars of 4/4: quarter notes, two half notes, and a rest with notes.
  const score = parse(":4 0.6 1.6 2.6 3.6 | :2 0.5 2.5 | :4 r 0.4 :8 1.4 2.4 :4 3.4");
  const steps = extractSteps(score, 0);
  const bars = barsOf(score);

  test("steps know their bar and their place in the score", () => {
    expect(bars.map((bar) => [bar.tick, bar.ticks, bar.beats, bar.beatTicks])).toEqual([
      [0, 3840, 4, 960],
      [3840, 3840, 4, 960],
      [7680, 3840, 4, 960],
    ]);
    expect(steps.map((step) => step.bar)).toEqual([0, 0, 0, 0, 1, 1, 2, 2, 2, 2]);
    expect(steps.slice(4).map((step) => step.tick)).toEqual([3840, 5760, 8640, 9600, 10080, 10560]);
  });

  test("a pass lays the steps and clicks of its bars out in seconds", () => {
    // At 120 quarter notes a minute a beat lasts half a second.
    const plan = planPass(steps, bars, 1, 2, 120);
    expect(plan.countIn).toBe(2);
    expect(plan.duration).toBe(4);
    expect(plan.clicks.map((click) => click.offset)).toEqual([
      -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5,
    ]);
    expect(plan.clicks.filter((click) => click.accent).map((click) => click.offset)).toEqual([
      -2, 0, 2,
    ]);
    expect(plan.steps).toEqual([
      { index: 4, offset: 0 },
      { index: 5, offset: 1 },
      { index: 6, offset: 2.5 },
      { index: 7, offset: 3 },
      { index: 8, offset: 3.25 },
      { index: 9, offset: 3.5 },
    ]);
  });

  test("the metre sets the count-in and the clicks", () => {
    const waltz = parse("\\ts 6 8 :8 0.6 0.6 0.6 0.6 0.6 0.6");
    const plan = planPass(extractSteps(waltz, 0), barsOf(waltz), 0, 0, 60);
    // Six eighth notes of half a second each.
    expect(plan.countIn).toBe(3);
    expect(plan.clicks.length).toBe(12);
    expect(plan.steps.map((step) => step.offset)).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
  });

  test("a looped passage speeds up after a pass that went well", () => {
    const hit = (error: number | null) => ({ hit: true, error });
    const miss = { hit: false, error: null };
    const good = summarize([hit(0.02), hit(-0.04), hit(null), hit(0.03), hit(0), hit(0), hit(0), hit(0), hit(0), miss]);
    expect(good.hits).toBe(9);
    expect(good.meanError).toBeCloseTo(0.09 / 8);
    expect(good.bias).toBeCloseTo(0.01 / 8);
    expect(nextSpeed(60, good, DEFAULT_SPEED_RULE)).toBe(65);
    expect(nextSpeed(98, good, DEFAULT_SPEED_RULE)).toBe(100);
    expect(nextSpeed(120, good, DEFAULT_SPEED_RULE)).toBe(120);
    const poor = summarize([hit(0), hit(0), miss, miss]);
    expect(nextSpeed(60, poor, DEFAULT_SPEED_RULE)).toBe(60);
  });
});

describe("checkable chord notes", () => {
  test("octave doubles are not checked on their own", () => {
    const em = compileTarget({ pitches: pitchesOf(SHAPES.Em) });
    // E2, B2 and G3 are checked; E3, B3 and E4 sit on overtones of E2 and B2.
    expect(em.checkable).toEqual([true, true, false, true, false, false]);
    expect(em.tolerated).toEqual([]);
  });

  test("chord notes an octave down are tolerated in the bass", () => {
    // Under D major: the F sharp and A of the sixth and fifth strings.
    const d = compileTarget({ pitches: pitchesOf(SHAPES.D) });
    expect(d.tolerated).toEqual([42, 45]);
    // Under C major: the open sixth string, and its G.
    const c = compileTarget({ pitches: pitchesOf(SHAPES.C) });
    expect(c.tolerated).toEqual([40, 43]);
  });
});
