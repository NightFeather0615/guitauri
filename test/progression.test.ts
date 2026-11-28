/** Chords to play in turn, bar by bar. */
import * as alphaTab from "@coderline/alphatab";
import { describe, expect, test } from "vitest";
import { OPEN_STRINGS, pitchesOf } from "../src/chords";
import { WaitModeSession } from "../src/dsp/session";
import { DEFAULT_VERIFIER_OPTIONS } from "../src/dsp/verifier";
import {
  barsText,
  MAX_PROGRESSION_BARS,
  type Progression,
  progressionId,
  progressionTex,
  readBars,
  readProgression,
} from "../src/exercises";
import { barsOf, extractSteps } from "../src/score";
import { analyze, chordNamed, CONDITIONS, shapeOf } from "./helpers";
import { strum, synthesize } from "./synth";

const BLUES_IN_G = "G7*4,C7*2,G7*2,D7,C7,G7,D7";

function read(written: string): Progression {
  const progression = readBars(written);
  if (progression === undefined) {
    throw new Error(`not a progression: ${written}`);
  }
  return progression;
}

function score(progression: Progression): alphaTab.model.Score {
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(progressionTex(progression), new alphaTab.Settings());
  return importer.readScore();
}

describe("chords written bar by bar", () => {
  test("a bar holds one chord, or two or four that share it", () => {
    const names = (written: string) => read(written).bars.map((bar) => bar.map((one) => one.chord.name));
    expect(names("G, C, D, G")).toEqual([["G"], ["C"], ["D"], ["G"]]);
    expect(names("G C  D,G")).toEqual([["G"], ["C"], ["D"], ["G"]]);
    expect(names("G-D,Em-C")).toEqual([["G", "D"], ["Em", "C"]]);
    expect(names("G-G-D-D")).toEqual([["G", "G", "D", "D"]]);
    expect(names("D/F#,F#m,Bb5")).toEqual([["D/F#"], ["F#m"], ["Bb5"]]);
  });

  test("a bar can be had several times over", () => {
    const bars = read(BLUES_IN_G).bars.map((bar) => bar[0].chord.name);
    expect(bars).toEqual(["G7", "G7", "G7", "G7", "C7", "C7", "G7", "G7", "D7", "C7", "G7", "D7"]);
    expect(read("G-D*2,C").bars.map((bar) => bar.length)).toEqual([2, 2, 1]);
  });

  test("a chord can come in another fingering, as in a chord check", () => {
    const [bar] = read("G:3x0003-C").bars;
    expect(bar[0]).toMatchObject({ chord: { name: "G" }, frets: [3, null, 0, 0, 0, 3], usual: false });
    expect(bar[1]).toMatchObject({ chord: { name: "C" }, usual: true });
  });

  test("anything else is not read", () => {
    for (const wrong of [
      "",
      " , ",
      "H7",
      "G,H7",
      // Three chords do not share a bar evenly, and five are too many.
      "G-C-D",
      "G-C-D-G-C",
      "G-",
      "G*0",
      "G*",
      "G*1.5",
      "G*100",
      "G:3x0000",
      `G*${MAX_PROGRESSION_BARS},C`,
    ]) {
      expect(readBars(wrong), JSON.stringify(wrong)).toBeUndefined();
    }
    expect(read(`G*${MAX_PROGRESSION_BARS}`).bars).toHaveLength(MAX_PROGRESSION_BARS);
  });

  test("a progression is a piece, and its id reads back as what was written", () => {
    const id = progressionId(read("G7 G7 G7 G7 C7 C7 G7 G7 D7 C7 G7 D7"));
    expect(id).toBe(`chord-progression:${BLUES_IN_G}`);
    expect(barsText(read("G-D, G-D, Em:022000"), ", ")).toBe("G-D*2, Em");
    const back = readProgression(id);
    expect(back === undefined ? null : progressionId(back)).toBe(id);
    expect(readProgression("chord-progression:")).toBeUndefined();
    expect(readProgression("chord-check:G")).toBeUndefined();
    // As a file would have it; with a space in it, it is not an id.
    expect(readProgression("chord-progression:G, C")).toBeUndefined();
    // An id is cut at 200 characters where routines are read, so a longer one is none.
    const long = `chord-progression:${Array.from({ length: 40 }, (_, i) => (i % 2 ? "Fmaj7/C" : "A7sus4")).join(",")}`;
    expect(long.length).toBeGreaterThan(200);
    expect(readProgression(long)).toBeUndefined();
  });
});

describe("a progression as a score", () => {
  test("every chord is strummed once, for its share of the bar", () => {
    const progression = read("G-D,Em,C-C-D-D");
    const made = score(progression);
    const steps = extractSteps(made, 0);
    expect(steps.map((step) => step.pitches)).toEqual(
      ["G", "D", "Em", "C", "C", "D", "D"].map((name) => pitchesOf(chordNamed(name).frets)),
    );
    expect(steps.map((step) => step.bar)).toEqual([0, 0, 1, 2, 2, 2, 2]);
    // Half a bar, a whole bar and quarters, at 960 ticks to a quarter note.
    expect(steps.map((step) => step.tick)).toEqual([0, 1920, 3840, 7680, 8640, 9600, 10560]);
    expect(barsOf(made).map((bar) => bar.ticks)).toEqual([3840, 3840, 3840]);
  });

  test("a blues has its twelve bars", () => {
    const made = score(read(BLUES_IN_G));
    expect(barsOf(made)).toHaveLength(12);
    expect(extractSteps(made, 0)).toHaveLength(12);
  });
});

describe.each(CONDITIONS)("a progression, played, $name", ({ noise, highPass }) => {
  /**
   * How far a progression gets when each chord is strummed `gap` seconds
   * after the one before. The strings a chord leaves out are damped, as a
   * hand changing chords does, unless `ringing`.
   */
  const play = (written: string, { gap = 1.2, ringing = false } = {}) => {
    const progression = read(written);
    const steps = extractSteps(score(progression), 0);
    const chords = progression.bars.flat();
    const notes = chords.flatMap((one, i) => {
      const start = 0.3 + i * gap;
      const damped = ringing
        ? []
        : one.frets.flatMap((fret, n) => (fret === null ? [{ midi: OPEN_STRINGS[n], start, string: 6 - n, amplitude: 0 }] : []));
      return [...damped, ...strum(shapeOf(one.frets), start)];
    });
    const signal = synthesize(notes, { duration: 0.3 + chords.length * gap + 0.8, noise, highPass });
    const session = new WaitModeSession(steps, DEFAULT_VERIFIER_OPTIONS);
    analyze(signal, (frame) => {
      session.push(frame);
    });
    return { done: session.results.length, steps: steps.length, retried: session.results.filter((result) => result.onsets > 1).length };
  };

  test.each([
    ["a blues in G", BLUES_IN_G],
    ["a blues in E", "E7*4,A7*2,E7*2,B7,A7,E7,B7"],
    ["two chords to a bar", "G-D,Em-C,G-D,C"],
    ["chords of every kind", "Cadd9,Dsus4,D/F#,E5,A5,Bm,F#m,G:3x0003"],
  ])("%s is followed chord by chord", (_, written) => {
    const { done, steps, retried } = play(written);
    expect([done, retried]).toEqual([steps, 0]);
  });

  test("strings that ring on from the chord before do not hold a chord up", () => {
    // Nothing is damped: the sixth string of E still sounds under A and D.
    for (const written of ["E,A,D,A,E,D", "E7*2,A7,E7,B7,A7,E7"]) {
      const { done, steps } = play(written, { ringing: true });
      expect(done, written).toBe(steps);
    }
  });

  test("the same chord twice needs two strums", () => {
    // Four bars of one chord, strummed only twice.
    const progression = read("G*4");
    const steps = extractSteps(score(progression), 0);
    const signal = synthesize([...strum(shapeOf(chordNamed("G").frets), 0.3), ...strum(shapeOf(chordNamed("G").frets), 1.5)], {
      duration: 4,
      noise,
      highPass,
    });
    const session = new WaitModeSession(steps, DEFAULT_VERIFIER_OPTIONS);
    analyze(signal, (frame) => {
      session.push(frame);
    });
    expect(session.results.length).toBe(2);
  });
});
