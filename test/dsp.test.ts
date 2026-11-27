import { describe, expect, test } from "vitest";
import { midiToName } from "../src/dsp/notes";
import { analyze, CONDITIONS } from "./helpers";
import { synthesize } from "./synth";

describe.each(CONDITIONS)("single notes, $name", ({ noise, highPass }) => {
  // E2 (open sixth string) to E5 (twelfth fret, first string).
  const pitches = Array.from({ length: 37 }, (_, i) => 40 + i);
  test.each(pitches)("detects MIDI %i", (midi) => {
    const signal = synthesize([{ midi, start: 0.05 }], { duration: 0.4, noise, highPass });
    const readings: number[] = [];
    analyze(signal, (frame) => {
      if (frame.time > 0.15 && frame.pitch !== null && frame.pitch.clarity >= 0.8) {
        readings.push(frame.pitch.midi);
      }
    });
    expect(readings.length, `${midiToName(midi)} never read clearly`).toBeGreaterThan(15);
    for (const reading of readings) {
      expect(Math.abs(reading - midi)).toBeLessThan(0.2);
    }
  });
});

describe("onsets", () => {
  test("one onset per pluck, also over ringing notes", () => {
    const starts = [0.2, 0.6, 1.0, 1.4, 1.8, 2.2];
    const midis = [40, 45, 50, 55, 59, 64];
    const signal = synthesize(
      starts.map((start, i) => ({ midi: midis[i], start })),
      { duration: 2.8, noise: 0.002 },
    );
    const onsets: number[] = [];
    analyze(signal, (frame) => {
      if (frame.onset) onsets.push(frame.time);
    });
    expect(onsets.length).toBe(starts.length);
    onsets.forEach((time, i) => {
      expect(time - starts[i]).toBeGreaterThan(0);
      expect(time - starts[i]).toBeLessThan(0.04);
    });
  });

  test("repeated plucks of the same note", () => {
    const starts = [0.2, 0.5, 0.8, 1.1];
    const signal = synthesize(
      starts.map((start) => ({ midi: 45, start })),
      { duration: 1.5, noise: 0.002 },
    );
    let count = 0;
    analyze(signal, (frame) => {
      if (frame.onset) count++;
    });
    expect(count).toBe(starts.length);
  });

  test("no onset in background noise", () => {
    const signal = synthesize([], { duration: 2, noise: 0.003 });
    let count = 0;
    analyze(signal, (frame) => {
      if (frame.onset) count++;
    });
    expect(count).toBe(0);
  });
});
