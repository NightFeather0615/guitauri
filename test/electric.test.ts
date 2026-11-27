/**
 * Conditions an electric guitar plugged straight into an audio interface
 * brings: no room, the full bass, mains hum from the pickups, and notes up
 * to the 24th fret. All synthesized; no real recording of one exists yet.
 */
import { describe, expect, test } from "vitest";
import { WaitModeSession } from "../src/dsp/session";
import { Tuner } from "../src/dsp/tuner";
import { DEFAULT_VERIFIER_OPTIONS, type Target } from "../src/dsp/verifier";
import { Analyzer } from "../src/dsp/analyzer";
import { analyze, SAMPLE_RATE } from "./helpers";
import { pitchesOf, SHAPES, strum, synthesize, type SynthNote } from "./synth";

/** Hum 26 and 14 dB below the notes, at both mains frequencies. */
const HUM = [
  { name: "quiet 60 Hz hum", hum: 0.01, mains: 60 },
  { name: "loud 60 Hz hum", hum: 0.04, mains: 60 },
  { name: "loud 50 Hz hum", hum: 0.04, mains: 50 },
];

/** Runs one session per exercise over the same signal, in a single pass. */
function runAll(signal: Float32Array, exercises: Target[][]): WaitModeSession[] {
  const sessions = exercises.map(
    (targets) => new WaitModeSession(targets, DEFAULT_VERIFIER_OPTIONS),
  );
  analyze(signal, (frame) => {
    for (const session of sessions) {
      session.push(frame);
    }
  });
  return sessions;
}

const run = (signal: Float32Array, targets: Target[]) => runAll(signal, [targets])[0];

const chordTarget = (name: string): Target => ({ pitches: pitchesOf(SHAPES[name]) });

describe.each(HUM)("$name", ({ hum, mains }) => {
  test("hum alone accepts nothing", () => {
    const signal = synthesize([], { duration: 3, noise: 0.0005, hum, mains });
    // B2, B3 and D4 sit closest to harmonics of the mains.
    const targets = [47, 59, 62, 40].map((midi) => [{ pitches: [midi] }]);
    const sessions = runAll(signal, [...targets, [chordTarget("G")], [chordTarget("D")]]);
    for (const session of sessions) {
      expect(session.results.length).toBe(0);
    }
  });

  test("a scale is accepted note by note", () => {
    const scale = [40, 43, 45, 47, 50, 52, 55, 57, 59, 62, 64];
    const notes: SynthNote[] = scale.map((midi, i) => ({ midi, start: 0.3 + i * 0.4 }));
    const signal = synthesize(notes, { duration: 5, noise: 0.0005, hum, mains });
    const session = run(signal, scale.map((midi) => ({ pitches: [midi] })));
    expect(session.done).toBe(true);
    session.results.forEach((result, i) => {
      expect(result.acceptedAt - notes[i].start).toBeGreaterThan(0);
      expect(result.acceptedAt - notes[i].start).toBeLessThan(0.3);
    });
  });

  test("wrong notes next to mains harmonics are rejected", () => {
    // A sharp 2 and C3 played where B2 is expected, then B2.
    const signal = synthesize(
      [
        { midi: 46, start: 0.3, string: 5 },
        { midi: 48, start: 1.0, string: 5 },
        { midi: 47, start: 1.7, string: 5 },
      ],
      { duration: 2.5, noise: 0.0005, hum, mains },
    );
    const session = run(signal, [{ pitches: [47] }]);
    expect(session.done).toBe(true);
    expect(session.results[0].acceptedAt).toBeGreaterThan(1.7);
  });

  test.each(Object.keys(SHAPES))("a strummed %s is accepted only as itself", (played) => {
    const signal = synthesize(strum(SHAPES[played], 0.3), {
      duration: 1.4,
      noise: 0.0005,
      hum,
      mains,
    });
    const shapes = Object.keys(SHAPES);
    const sessions = runAll(
      signal,
      shapes.map((expected) => [chordTarget(expected)]),
    );
    const accepted = shapes.filter((_, i) => sessions[i].results.length > 0);
    expect(accepted).toEqual([played]);
  });

  test("the tuner reads a string through the hum", () => {
    // Open B string, 12 cents sharp. Its pitch is 49 cents above twice the
    // mains frequency of 60 Hz.
    const tuner = new Tuner();
    const signal = synthesize([{ midi: 59.12, start: 0.1 }], { duration: 1, noise: 0.0005, hum, mains });
    const analyzer = new Analyzer(SAMPLE_RATE);
    let time = 0;
    for (let i = 0; i + analyzer.hopSize <= signal.length; i += analyzer.hopSize) {
      const frame = analyzer.push(signal.subarray(i, i + analyzer.hopSize));
      tuner.push(frame);
      time = frame.time;
    }
    const reading = tuner.read(time);
    expect(reading?.string).toBe(4);
    expect(Math.abs((reading?.cents ?? 99) - 12)).toBeLessThan(4);
  });
});

describe("high positions", () => {
  // The first string from the 12th to the 24th fret.
  test.each([76, 79, 81, 84, 86, 88])("MIDI %i is accepted, and not the notes around it", (midi) => {
    const signal = synthesize(
      [
        { midi: midi - 1, start: 0.2, string: 1 },
        { midi: midi + 1, start: 0.8, string: 1 },
        { midi, start: 1.4, string: 1 },
      ],
      { duration: 2.2, noise: 0.0005 },
    );
    const session = run(signal, [{ pitches: [midi] }]);
    expect(session.done).toBe(true);
    expect(session.results[0].acceptedAt).toBeGreaterThan(1.4);
    expect(session.results[0].acceptedAt).toBeLessThan(1.7);
  });
});
