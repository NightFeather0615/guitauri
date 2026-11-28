import { type Chord, chordVoicings, type Fingering, findChord, OPEN_STRINGS } from "../src/chords";
import { Analyzer, type Frame } from "../src/dsp/analyzer";
import type { Voicings } from "../src/dsp/changes";
import type { Shape } from "./synth";

export const SAMPLE_RATE = 48000;

/** Conditions: clean, and through an imitation of a small microphone. */
export const CONDITIONS = [
  { name: "clean", noise: 0.001, highPass: undefined },
  { name: "small mic", noise: 0.003, highPass: 250 },
];

/** Runs `signal` through an analyzer and hands every frame to `visit`. */
export function analyze(
  signal: Float32Array,
  visit: (frame: Frame) => void,
  sampleRate = SAMPLE_RATE,
): void {
  const analyzer = new Analyzer(sampleRate);
  const hop = analyzer.hopSize;
  for (let i = 0; i + hop <= signal.length; i += hop) {
    visit(analyzer.push(signal.subarray(i, i + hop)));
  }
}

/**
 * `frame` as it would be `seconds` later. Unlike a copy, it leaves the pitch
 * to be worked out only when it is asked for.
 */
export function later(frame: Frame, seconds: number): Frame {
  return Object.create(frame, { time: { value: frame.time + seconds, enumerable: true } }) as Frame;
}

/** The chord of the table with a name. */
export function chordNamed(name: string): Chord {
  const found = findChord(name);
  if (found === undefined) {
    throw new Error(`no chord ${name}`);
  }
  return found;
}

/** A fingering as the notes on strings 6 to 1, for the synthesizer. */
export function shapeOf(frets: Fingering): Shape {
  return frets.map((fret, i) => (fret === null ? null : OPEN_STRINGS[i] + fret));
}

/** A chord of the table in every way to finger it, to listen for. */
export function voicingsOf(name: string): Voicings {
  return chordVoicings(chordNamed(name)).map((pitches) => ({ pitches }));
}
