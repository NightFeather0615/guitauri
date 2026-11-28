import { describe, expect, test } from "vitest";
import { midiToName } from "../src/dsp/notes";
import { YinDetector } from "../src/dsp/yin";
import { analyze, CONDITIONS } from "./helpers";
import { SHAPES, strum, synthesize } from "./synth";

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

describe("the pitch detector", () => {
  /**
   * YIN as it is written down: for every lag, one sum of squared
   * differences. The detector gets the same sums from three transforms.
   */
  function plain(input: Float32Array, sampleRate: number, bufferSize: number) {
    const offset = input.length - bufferSize;
    const tauMin = Math.max(2, Math.floor(sampleRate / 1500));
    const tauMax = Math.min(Math.ceil(sampleRate / 70), Math.floor(bufferSize / 2));
    const integration = bufferSize - tauMax - 1;
    const cmnd = new Float32Array(tauMax + 2);
    cmnd[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= tauMax + 1; tau++) {
      let sum = 0;
      for (let j = 0; j < integration; j++) {
        const delta = input[offset + j] - input[offset + j + tau];
        sum += delta * delta;
      }
      running += sum;
      cmnd[tau] = running > 0 ? (sum * tau) / running : 1;
    }
    if (running <= 1e-12) {
      return null;
    }
    let best = -1;
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (cmnd[tau] < 0.15) {
        while (tau + 1 <= tauMax && cmnd[tau + 1] < cmnd[tau]) {
          tau++;
        }
        best = tau;
        break;
      }
    }
    if (best < 0) {
      best = tauMin;
      for (let tau = tauMin + 1; tau <= tauMax; tau++) {
        if (cmnd[tau] < cmnd[best]) {
          best = tau;
        }
      }
    }
    const a = cmnd[best - 1];
    const b = cmnd[best];
    const c = cmnd[best + 1];
    const denominator = a - 2 * b + c;
    const shift = denominator > 1e-12 ? Math.max(-1, Math.min(1, (0.5 * (a - c)) / denominator)) : 0;
    return { frequency: sampleRate / (best + shift), clarity: Math.max(0, Math.min(1, 1 - (b - 0.25 * (a - c) * shift))) };
  }

  const signals: [string, number, Float32Array][] = [
    ["a low note", 48000, synthesize([{ midi: 40, start: 0.05 }], { duration: 0.6, noise: 0.001 })],
    ["a high note", 48000, synthesize([{ midi: 76, start: 0.05 }], { duration: 0.6, noise: 0.001 })],
    ["a note without its bass", 48000, synthesize([{ midi: 45, start: 0.05 }], { duration: 0.6, noise: 0.003, highPass: 250 })],
    ["a note over another", 48000, synthesize([{ midi: 40, start: 0.05 }, { midi: 57, start: 0.3 }], { duration: 0.6, noise: 0.001 })],
    ["a chord", 48000, synthesize(strum(SHAPES.G, 0.05), { duration: 0.6, noise: 0.001 })],
    ["noise", 48000, synthesize([], { duration: 0.6, noise: 0.01 })],
    ["silence", 48000, new Float32Array(48000 * 0.6)],
    ["a note at 44.1 kHz", 44100, synthesize([{ midi: 52, start: 0.05 }], { sampleRate: 44100, duration: 0.6, noise: 0.001 })],
    ["a note at 96 kHz", 96000, synthesize([{ midi: 52, start: 0.05 }], { sampleRate: 96000, duration: 0.6, noise: 0.001 })],
  ];

  test.each(signals)("hears %s as summing lag by lag does", (_, sampleRate, signal) => {
    const bufferSize = 2048 * 2 ** Math.round(Math.log2(sampleRate / 48000));
    const detector = new YinDetector(sampleRate, { bufferSize });
    let compared = 0;
    for (let end = bufferSize; end <= signal.length; end += bufferSize / 4) {
      const window = signal.subarray(end - bufferSize, end);
      const heard = detector.detect(window);
      const expected = plain(window, sampleRate, bufferSize);
      if (expected === null || heard === null) {
        expect(heard).toBe(expected);
        continue;
      }
      expect(heard.frequency / expected.frequency).toBeCloseTo(1, 6);
      expect(heard.clarity).toBeCloseTo(expected.clarity, 5);
      compared++;
    }
    expect(compared > 0).toBe(signal.some((sample) => sample !== 0));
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
