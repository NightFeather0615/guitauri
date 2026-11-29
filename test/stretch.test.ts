/** Audio made slower or faster: what it keeps and where things end up. */
import { readFileSync } from "node:fs";
import * as alphaTab from "@coderline/alphatab";
import { describe, expect, test } from "vitest";
import { renderBacking } from "../src/backing";
import { align } from "../src/dsp/align";
import { Stretch, stretch } from "../src/dsp/stretch";
import { writtenNotes } from "../src/score";
import { analyze } from "./helpers";

const RATE = 44100;
const soundFont = new Uint8Array(
  readFileSync("node_modules/@coderline/alphatab/dist/soundfont/sonivox.sf2"),
);

/** Twenty-four bars that never repeat, as in the tests of laying a recording against a score. */
function piece(): alphaTab.model.Score {
  let seed = 11;
  const next = (below: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * below);
  };
  const chords = ["(0.1 0.2 0.3 2.4 2.5 0.6)", "(3.1 0.2 0.3 0.4 2.5 3.6)", "(0.1 1.2 0.3 2.4 3.5)", "(2.1 3.2 2.3 0.4)"];
  const bars: string[] = [];
  for (let bar = 0; bar < 32; bar++) {
    const beats: string[] = [];
    for (let beat = 0; beat < 4; beat++) {
      beats.push(next(4) === 0 ? `:4 ${chords[next(chords.length)]}` : `:8 ${next(8)}.${1 + next(4)} ${next(8)}.${1 + next(4)}`);
    }
    bars.push(beats.join(" "));
  }
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(`\\tempo 120\n${bars.join(" |\n")}`, new alphaTab.Settings());
  return importer.readScore();
}

const SCORE = piece();
const NOTES = writtenNotes(SCORE, 0);
const PLAYED = renderBacking({ score: SCORE, tracks: [0], from: 0, to: 31, bpm: 120, sampleRate: RATE, soundFont });

/** How loud `signal` is in every stretch of 10 ms. */
function levels(signal: Float32Array): number[] {
  const size = Math.round(0.01 * RATE);
  const out: number[] = [];
  for (let from = 0; from + size <= signal.length; from += size) {
    let sum = 0;
    for (let i = from; i < from + size; i++) {
      sum += signal[i] ** 2;
    }
    out.push(Math.sqrt(sum / size));
  }
  return out;
}

describe("stretching audio in time", { timeout: 120000 }, () => {
  test.each([1.25, 2, 0.8])("a steady tone stays one tone, as loud throughout, at %f times its length", (factor) => {
    const tone = Float32Array.from({ length: 2 * RATE }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 196 * i) / RATE));
    const [slow] = stretch([tone], RATE, factor);
    expect(slow.length).toBe(Math.round(tone.length * factor));
    // Away from its ends it neither flutters nor drops out: it stays within
    // a decibel of the 0.354 it had.
    const loud = levels(slow).slice(5, -5);
    expect(Math.min(...loud)).toBeGreaterThan(0.315);
    expect(Math.max(...loud)).toBeLessThan(0.397);
    const heard = new Set<number>();
    analyze(slow, (frame) => {
      if (frame.pitch !== null && frame.pitch.clarity > 0.9) {
        heard.add(Math.round(frame.pitch.midi));
      }
    }, RATE);
    expect([...heard]).toEqual([55]);
  });

  test("audio at its own length is left as it is", () => {
    const [same] = stretch([PLAYED.left], RATE, 1);
    expect(same).toEqual(PLAYED.left);
    expect(same).not.toBe(PLAYED.left);
  });

  test.each([1.25, 1.6, 2])("a piece at %f times its length is found at that much slower a tempo, steady", (factor) => {
    const [slow] = stretch([PLAYED.left], RATE, factor);
    const found = align(slow, RATE, NOTES, 120 / factor);
    expect(found).not.toBeNull();
    expect(Math.abs((found?.bpm ?? 0) - 120 / factor)).toBeLessThan(0.05);
    expect(Math.abs(found?.offset ?? 9)).toBeLessThan(0.02);
    // Its beats lie where they should, to within what a piece may be moved.
    expect(found?.drift).toBeLessThan(0.025);
    expect(found?.standsOut).toBeGreaterThan(3);
  });

  test("both channels are cut at the same places", () => {
    const [left, right] = stretch([PLAYED.left, PLAYED.right], RATE, 1.5);
    const [alone] = stretch([PLAYED.left, PLAYED.right].map((channel) => channel.slice()), RATE, 1.5);
    expect(left).toEqual(alone);
    expect(right.length).toBe(left.length);
  });

  test("it is the same done bit by bit", () => {
    const whole = stretch([PLAYED.left], RATE, 1.3)[0];
    const piecewise = new Stretch([PLAYED.left], RATE, 1.3);
    let steps = 0;
    while (!piecewise.step(0.5, RATE)) {
      steps++;
    }
    expect(steps).toBeGreaterThan(20);
    expect(piecewise.progress).toBe(1);
    expect(piecewise.output[0]).toEqual(whole);
  });

  test("next to nothing comes out as silence of the right length", () => {
    const [out] = stretch([new Float32Array(100)], RATE, 2);
    expect(out).toEqual(new Float32Array(200));
    expect(stretch([], RATE, 2)).toEqual([]);
  });
});
