/** A backing rendered from a score, laid against the pass it is to go with. */
import { readFileSync } from "node:fs";
import * as alphaTab from "@coderline/alphatab";
import { describe, expect, test } from "vitest";
import { BackingRender, renderBacking } from "../src/backing";
import { planPass } from "../src/plan";
import { barsOf, extractSteps } from "../src/score";
import { analyze, SAMPLE_RATE } from "./helpers";

const soundFont = new Uint8Array(
  readFileSync("node_modules/@coderline/alphatab/dist/soundfont/sonivox.sf2"),
);

function parse(tex: string): alphaTab.model.Score {
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(tex, new alphaTab.Settings());
  return importer.readScore();
}

// A guitar high up and a bass far below it, so that they can be told apart
// by ear. The second bar is repeated and the third slows down: neither is to
// show in the audio.
const SCORE = parse(`\\tempo 120
\\track "Guitar"
\\staff {tabs}
:4 12.1 12.1 12.1 12.1 | \\ro \\rc 2 :8 12.1 14.1 12.1 14.1 12.1 14.1 12.1 14.1 | \\tempo 60 :4 15.1 15.1 15.1 15.1 | 17.1 r 17.1 r
\\track "Bass"
\\staff {tabs}
\\instrument 33
\\tuning G2 D2 A1 E1
:2 12.4 12.4 | 15.4 15.4 | 17.4 17.4 | 19.4 19.4
`);

/** Seconds from a note beginning to the frame that reports its attack. */
const DETECTION = 0.02;

/** Seconds of silence put before the audio, to hear its first note begin. */
const LEAD = 0.25;

/** When attacks are heard in `signal`, and the notes heard clearly in it. */
function listen(signal: Float32Array): { onsets: number[]; notes: Set<number> } {
  const onsets: number[] = [];
  const notes = new Set<number>();
  const led = new Float32Array(Math.round(LEAD * SAMPLE_RATE) + signal.length);
  led.set(signal, led.length - signal.length);
  analyze(led, (frame) => {
    if (frame.onset && frame.rmsDb > -50) {
      onsets.push(frame.time - LEAD);
    }
    const pitch = frame.pitch;
    if (pitch !== null && pitch.clarity > 0.9 && frame.rmsDb > -40) {
      notes.add(Math.round(pitch.midi));
    }
  });
  return { onsets, notes };
}

function render(tracks: number[], from: number, to: number, bpm: number): Float32Array {
  return renderBacking({ score: SCORE, tracks, from, to, bpm, sampleRate: SAMPLE_RATE, soundFont }).left;
}

describe("a backing", () => {
  const bars = barsOf(SCORE);
  const guitar = extractSteps(SCORE, 0);

  test("has its two tracks", () => {
    expect(SCORE.tracks.map((track) => track.name)).toEqual(["Guitar", "Bass"]);
    expect(bars).toHaveLength(4);
  });

  test.each([
    { from: 0, to: 3, bpm: 120 },
    { from: 0, to: 3, bpm: 90 },
    { from: 1, to: 2, bpm: 120 },
    { from: 2, to: 3, bpm: 75 },
  ])("of bars $from to $to at $bpm has every note where the pass expects it", ({ from, to, bpm }) => {
    const plan = planPass(guitar, bars, from, to, bpm);
    const signal = render([0], from, to, bpm);
    expect(Math.abs(signal.length / SAMPLE_RATE - plan.duration)).toBeLessThan(0.001);
    const { onsets } = listen(signal);
    for (const step of plan.steps) {
      const nearest = Math.min(...onsets.map((onset) => Math.abs(onset - DETECTION - step.offset)));
      expect(nearest, `note at ${step.offset.toFixed(3)} s`).toBeLessThan(0.025);
    }
    // And no more than those: the repeat is not played twice.
    expect(onsets.length).toBe(plan.steps.length);
  });

  test("holds only the tracks asked for", () => {
    const high = listen(render([0], 0, 0, 120)).notes;
    const low = listen(render([1], 0, 0, 120)).notes;
    // The twelfth fret of the first string, and that of a bass's fourth.
    expect([...high]).toEqual([76]);
    expect([...low]).toEqual([40]);
  });

  test("is the same rendered bit by bit", () => {
    const request = { score: SCORE, tracks: [0, 1], from: 0, to: 1, bpm: 120, sampleRate: SAMPLE_RATE, soundFont };
    const whole = renderBacking(request);
    const piecewise = new BackingRender(request);
    const left = new Float32Array(piecewise.frames);
    const right = new Float32Array(piecewise.frames);
    let steps = 0;
    while (!piecewise.step(left, right, 0.25)) {
      steps++;
    }
    expect(steps).toBeGreaterThan(10);
    expect(piecewise.progress).toBe(1);
    expect(left).toEqual(whole.left);
    expect(right).toEqual(whole.right);
  });

  test("is empty without a track to hear or a bar to play", () => {
    expect(render([], 0, 3, 120)).toHaveLength(0);
    expect(render([5], 0, 3, 120)).toHaveLength(0);
    expect(render([0], 7, 9, 120)).toHaveLength(0);
  });

  test("leaves the score as it was", () => {
    render([0, 1], 0, 3, 90);
    expect(SCORE.tempo).toBe(120);
    expect(SCORE.masterBars[1].isRepeatStart).toBe(true);
    expect(SCORE.masterBars[2].tempoAutomations).toHaveLength(1);
  });
});
