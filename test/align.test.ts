/** A score laid against recordings of it, here played by alphaTab's synthesizer. */
import { readFileSync } from "node:fs";
import * as alphaTab from "@coderline/alphatab";
import { describe, expect, test } from "vitest";
import { renderBacking } from "../src/backing";
import { align } from "../src/dsp/align";
import { writtenNotes } from "../src/score";

const RATE = 44100;
const soundFont = new Uint8Array(
  readFileSync("node_modules/@coderline/alphatab/dist/soundfont/sonivox.sf2"),
);

/** Forty bars that never repeat: single notes and chords, in eighths and quarters. */
function piece(): alphaTab.model.Score {
  let seed = 7;
  const next = (below: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * below);
  };
  const chords = ["(0.1 0.2 0.3 2.4 2.5 0.6)", "(3.1 0.2 0.3 0.4 2.5 3.6)", "(0.1 1.2 0.3 2.4 3.5)", "(2.1 3.2 2.3 0.4)", "(0.1 1.2 2.3 2.4 0.5)"];
  const bars: string[] = [];
  for (let bar = 0; bar < 40; bar++) {
    const beats: string[] = [];
    for (let beat = 0; beat < 4; beat++) {
      if (next(4) === 0) {
        beats.push(`:4 ${chords[next(chords.length)]}`);
      } else {
        beats.push(`:8 ${next(8)}.${1 + next(4)} ${next(8)}.${1 + next(4)}`);
      }
    }
    bars.push(beats.join(" "));
  }
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(`\\tempo 120\n${bars.join(" |\n")}`, new alphaTab.Settings());
  return importer.readScore();
}

const SCORE = piece();
const NOTES = writtenNotes(SCORE, 0);

function played(bpm: number, from = 0, to = 39): Float32Array {
  return renderBacking({ score: SCORE, tracks: [0], from, to, bpm, sampleRate: RATE, soundFont }).left;
}

/** `audio` with `seconds` of near silence before it, or with as much cut off its beginning. */
function shifted(audio: Float32Array, seconds: number): Float32Array {
  const samples = Math.round(seconds * RATE);
  if (samples <= 0) {
    return audio.slice(-samples);
  }
  const out = new Float32Array(samples + audio.length);
  out.set(audio, samples);
  return out;
}

describe("laying a recording against its score", { timeout: 120000 }, () => {
  const straight = played(120);

  test("the score has what it takes", () => {
    expect(SCORE.masterBars).toHaveLength(40);
    expect(NOTES.length).toBeGreaterThan(300);
    expect(NOTES.every((note) => note.struck)).toBe(true);
  });

  test.each([0, 0.7, 3.215, 12.5, -1.55, -6.2])("finds the first bar %f s into the recording", (offset) => {
    const found = align(shifted(straight, offset), RATE, NOTES, 120);
    expect(found).not.toBeNull();
    expect(found?.bpm).toBe(120);
    expect(Math.abs((found?.offset ?? 99) - offset)).toBeLessThan(0.012);
    expect(found?.drift).toBeLessThan(0.02);
    expect(found?.standsOut).toBeGreaterThan(3);
  });

  test.each([118.5, 120.4, 121])("finds a recording to run at %f where the score says 120", (bpm) => {
    const found = align(shifted(played(bpm), 2), RATE, NOTES, 120);
    expect(Math.abs((found?.bpm ?? 0) - bpm)).toBeLessThan(0.03);
    expect(Math.abs((found?.offset ?? 99) - 2)).toBeLessThan(0.03);
    expect(found?.drift).toBeLessThan(0.03);
  });

  test("shows a recording that changes its tempo on the way", () => {
    // The first half at 120, the second at 116.
    const first = played(120, 0, 19);
    const second = played(116, 20, 39);
    const audio = new Float32Array(first.length + second.length);
    audio.set(first);
    audio.set(second, first.length);
    const found = align(audio, RATE, NOTES, 120);
    expect(found?.drift).toBeGreaterThan(0.08);
  });

  test("does not stand out where the recording is of something else", () => {
    // The same piece a fourth higher and backwards in time: its notes are
    // others, at other times.
    const other = straight.slice().reverse();
    const found = align(other, RATE, NOTES.map((note) => ({ ...note, pitch: note.pitch + 5 })), 120);
    expect(found?.standsOut ?? 0).toBeLessThan(3);
  });

  test("tells nothing from next to nothing", () => {
    expect(align(new Float32Array(100), RATE, NOTES, 120)).toBeNull();
    expect(align(straight, RATE, NOTES.slice(0, 2), 120)).toBeNull();
  });
});
