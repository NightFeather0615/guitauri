/**
 * Lays recordings against a score the way the app does, and prints where it
 * finds the score in them. For trying a recording that the app places wrongly.
 *
 *     ALIGN_SCORE=<score file> ALIGN_AUDIO=<wav>[;<wav>...] pnpm vitest run test/align-file.test.ts --silent=false
 *
 * Several recordings are mixed, as stems of one are. `ALIGN_TRACK` chooses
 * the track of the score, counted from one. Without `ALIGN_SCORE` it does
 * nothing.
 */
import { readFileSync } from "node:fs";
import * as alphaTab from "@coderline/alphatab";
import { expect, test } from "vitest";
import { align } from "../src/dsp/align";
import { writtenNotes } from "../src/score";
import { readWav } from "./wav";

const scorePath = process.env.ALIGN_SCORE;
const audioPaths = (process.env.ALIGN_AUDIO ?? "").split(";").filter((path) => path !== "");

test.skipIf(scorePath === undefined)("lay recordings against a score", { timeout: 600000 }, () => {
  const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
    new Uint8Array(readFileSync(scorePath as string)),
    new alphaTab.Settings(),
  );
  const track = Number(process.env.ALIGN_TRACK ?? 1) - 1;
  const notes = writtenNotes(score, track);
  const stems = audioPaths.map((path) => readWav(path));
  expect(stems.length).toBeGreaterThan(0);
  const { sampleRate } = stems[0];
  const mix = new Float32Array(Math.max(...stems.map((stem) => stem.samples.length)));
  for (const stem of stems) {
    expect(stem.sampleRate).toBe(sampleRate);
    stem.samples.forEach((sample, i) => {
      mix[i] += sample;
    });
  }
  const began = performance.now();
  const found = align(mix, sampleRate, notes, score.tempo);
  console.log(
    `${score.title || scorePath}: track ${track + 1} of ${score.tracks.length}, ${notes.length} notes, ` +
      `tempo ${score.tempo}; ${audioPaths.length} recording(s), ${(mix.length / sampleRate).toFixed(1)} s`,
  );
  console.log(found === null ? "too little to tell" : JSON.stringify(found), `in ${((performance.now() - began) / 1000).toFixed(1)} s`);
});
