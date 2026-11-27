/**
 * Prints what a recording in `test/fixtures/` contains and how a session
 * over its exercise goes: every attack with the pitch heard after it, and
 * every accepted step. For labelling new recordings and chasing misjudgments.
 *
 *     INSPECT=<file name without extension> pnpm vitest run test/inspect.test.ts
 *
 * The steps are read from the JSON exported next to the audio, or from
 * `STEPS`, a comma-separated list of MIDI notes. `FROM` and `TO` (seconds)
 * add a line for every tenth of a second in that range.
 */
import { existsSync, readFileSync } from "node:fs";
import { test } from "vitest";
import { Analyzer, type Frame } from "../src/dsp/analyzer";
import type { SpectralPeaks } from "../src/dsp/chroma";
import { midiToName } from "../src/dsp/notes";
import { WaitModeSession } from "../src/dsp/session";
import {
  chordEvidence,
  compileTarget,
  DEFAULT_VERIFIER_OPTIONS,
  type Target,
} from "../src/dsp/verifier";
import { readWav } from "./wav";

const name = process.env.INSPECT;
const from = Number(process.env.FROM ?? Infinity);
const to = Number(process.env.TO ?? -Infinity);

function decibels(amplitude: number): string {
  return (20 * Math.log10(amplitude + 1e-9)).toFixed(0);
}

function peakNear(peaks: SpectralPeaks, frequency: number): number {
  const tolerance = Math.max(frequency * (2 ** (40 / 1200) - 1), 0.6 * peaks.binHz);
  let best = 0;
  for (let i = 0; i < peaks.frequencies.length; i++) {
    if (Math.abs(peaks.frequencies[i] - frequency) <= tolerance) {
      best = Math.max(best, peaks.amplitudes[i]);
    }
  }
  return best;
}

/** The strongest spectral peaks, as note names with their level in dB. */
function strongestPeaks(peaks: SpectralPeaks, count: number): string {
  return peaks.frequencies
    .map((frequency, i) => ({ frequency, amplitude: peaks.amplitudes[i] }))
    .sort((a, b) => b.amplitude - a.amplitude)
    .slice(0, count)
    .sort((a, b) => a.frequency - b.frequency)
    .map((p) => `${midiToName(69 + 12 * Math.log2(p.frequency / 440))}:${decibels(p.amplitude)}`)
    .join(" ");
}

function describe(frame: Frame): string {
  const pitch = frame.pitch;
  const heard =
    pitch === null ? "-" : `${midiToName(pitch.midi)}${pitch.clarity >= 0.8 ? "" : "?"}(${pitch.clarity.toFixed(2)})`;
  return `${frame.rmsDb.toFixed(0)}dB yin ${heard.padEnd(10)} peaks ${strongestPeaks(frame.peaks, 7)}`;
}

/** Which notes of a chord the spectrum shows, and how much else there is. */
function describeChord(frame: Frame, target: Target): string {
  const compiled = compileTarget(target);
  const evidence = chordEvidence(frame.peaks, compiled);
  const notes = compiled.pitches.map((pitch, i) => {
    const strength = evidence.strengths[i];
    return `${midiToName(pitch)}:${strength === null ? "-" : strength.toFixed(2)}`;
  });
  return `want ${notes.join(" ")} other ${evidence.unexplained.toFixed(2)} foreign ${evidence.foreign.toFixed(2)}`;
}

test.skipIf(name === undefined)("inspect a recording", { timeout: 300000 }, () => {
  const base = `test/fixtures/${name}`;
  const { sampleRate, samples } = readWav(`${base}.wav`);
  let targets: Target[] = existsSync(`${base}.json`)
    ? JSON.parse(readFileSync(`${base}.json`, "utf8")).steps
    : [];
  if (process.env.STEPS !== undefined) {
    targets = process.env.STEPS.split(",").map((midi) => ({ pitches: [Number(midi)] }));
  }
  const analyzer = new Analyzer(sampleRate);
  const session = new WaitModeSession(targets, DEFAULT_VERIFIER_OPTIONS);
  const hop = analyzer.hopSize;
  const lines: string[] = [];
  // Attacks are described a moment later, once the spectrum shows the note.
  const pending: number[] = [];
  let count = 0;
  for (let i = 0; i + hop <= samples.length; i += hop) {
    const frame = analyzer.push(samples.subarray(i, i + hop));
    count++;
    if (frame.onset) {
      lines.push(`${frame.time.toFixed(3)} ONSET flux ${analyzer.flux.toFixed(2)} ${frame.rmsDb.toFixed(0)}dB`);
      pending.push(frame.time);
    }
    const current = targets[session.currentIndex];
    const chord = current !== undefined && current.pitches.length > 1;
    while (pending.length > 0 && frame.time >= pending[0] + 0.18) {
      const wanted = chord ? ` | ${describeChord(frame, current)}` : "";
      lines.push(`${frame.time.toFixed(3)}   after ${pending.shift()?.toFixed(3)}: ${describe(frame)}${wanted}`);
    }
    const result = session.push(frame);
    if (result !== null && current !== undefined) {
      const expected = current.pitches.map(midiToName).join(" ");
      const lower = current.pitches.length === 1 ? ` f0 ${decibels(peakNear(frame.peaks, 440 * 2 ** ((current.pitches[0] - 69) / 12)))}dB` : "";
      const mark = current.legato ? " (legato)" : "";
      lines.push(`${frame.time.toFixed(3)} ACCEPT #${result.index + 1} ${expected}${mark} via ${result.via}${lower} | ${describe(frame)}`);
    }
    if (frame.time >= from && frame.time <= to && count % 9 === 0) {
      const evidence = session.noteEvidence;
      const spectral =
        evidence === null
          ? ""
          : ` | want ${current?.pitches.map(midiToName).join(" ")}: str ${evidence.strength.toFixed(2)} rise ${evidence.rise.toFixed(1)} comb ${evidence.harmonics}/${evidence.harmonicsGrown} lower ${evidence.lowerNote} loud ${evidence.loudness.toFixed(2)}/${evidence.levelShare.toFixed(2)}`;
      const wanted = chord ? ` | ${describeChord(frame, current)}` : spectral;
      lines.push(`${frame.time.toFixed(3)}     ${describe(frame)}${wanted}`);
    }
  }
  console.log(`${name}: ${(samples.length / sampleRate).toFixed(1)} s, ${session.results.length}/${targets.length} steps`);
  for (const line of lines) {
    console.log(line);
  }
});
