import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { Analyzer } from "../src/dsp/analyzer";
import { TUNED_FOR, Tuner, type TunerFrame, TuningCheck } from "../src/dsp/tuner";
import { SAMPLE_RATE } from "./helpers";
import { synthesize } from "./synth";
import { readWav } from "./wav";

/** A hop with a clear pitch of `midi`. */
const hop = (time: number, midi: number, clarity = 0.95): TunerFrame => ({
  time,
  rmsDb: -30,
  pitch: { frequency: 440 * 2 ** ((midi - 69) / 12), midi, clarity },
});

describe("tuner", () => {
  test("picks the nearest string and reports the deviation", () => {
    const tuner = new Tuner();
    for (let i = 0; i < 20; i++) {
      tuner.push(hop(i * 0.01, 44.7));
    }
    const reading = tuner.read(0.2);
    expect(reading?.string).toBe(1);
    expect(reading?.cents).toBeCloseTo(-30, 5);
  });

  test("a locked string is measured even when another is nearer", () => {
    const tuner = new Tuner();
    tuner.locked = 0;
    for (let i = 0; i < 20; i++) {
      tuner.push(hop(i * 0.01, 43));
    }
    expect(tuner.read(0.2)).toEqual({ string: 0, cents: 300 });
  });

  test("octave jumps and unclear hops do not move the reading", () => {
    const tuner = new Tuner();
    for (let i = 0; i < 20; i++) {
      tuner.push(hop(i * 0.01, i % 7 === 3 ? 52.1 : 40.1));
      tuner.push(hop(i * 0.01 + 0.005, 47, 0.4));
    }
    const reading = tuner.read(0.2);
    expect(reading?.string).toBe(0);
    expect(reading?.cents).toBeCloseTo(10, 5);
  });

  test("the reading stays up briefly after the sound, then clears", () => {
    const tuner = new Tuner();
    tuner.push(hop(1, 64));
    expect(tuner.read(2)).not.toBeNull();
    expect(tuner.read(2.6)).toBeNull();
  });

  test.each([
    [0, -35],
    [2, 12],
    [5, 0],
  ])("string %i detuned by %i cents is read to within 3 cents", (string, cents) => {
    const tuner = new Tuner();
    const midi = [40, 45, 50, 55, 59, 64][string] + cents / 100;
    const signal = synthesize([{ midi, start: 0.05 }], { duration: 0.8, noise: 0.002 });
    const analyzer = new Analyzer(SAMPLE_RATE);
    let time = 0;
    for (let i = 0; i + analyzer.hopSize <= signal.length; i += analyzer.hopSize) {
      const frame = analyzer.push(signal.subarray(i, i + analyzer.hopSize));
      tuner.push(frame);
      time = frame.time;
    }
    const reading = tuner.read(time);
    expect(reading?.string).toBe(string);
    expect(Math.abs((reading?.cents ?? 99) - cents)).toBeLessThan(3);
  });

  // The recordings are not part of the repository.
  const recording = "test/fixtures/repeated-notes_20261127-090935.wav";

  test.skipIf(!existsSync(recording))("the sixth string in a desk-microphone recording reads a little flat", () => {
    // Repeated plucks of the open low E, 7.1 to 9.6 s.
    const { sampleRate, samples } = readWav(recording);
    const analyzer = new Analyzer(sampleRate);
    const tuner = new Tuner();
    const cents: number[] = [];
    for (let i = 0; i + analyzer.hopSize <= samples.length; i += analyzer.hopSize) {
      const frame = analyzer.push(samples.subarray(i, i + analyzer.hopSize));
      tuner.push(frame);
      const reading = tuner.read(frame.time);
      if (frame.time > 7.4 && frame.time < 9.6 && reading !== null) {
        expect(reading.string).toBe(0);
        cents.push(reading.cents);
      }
    }
    cents.sort((a, b) => a - b);
    const median = cents[Math.floor(cents.length / 2)];
    expect(median).toBeLessThan(-4);
    expect(median).toBeGreaterThan(-14);
  });
});

describe("tuning the guitar string by string", () => {
  /** Holds a reading for `seconds` from `from`, a hundredth of a second at a time. */
  const hold = (check: TuningCheck, from: number, seconds: number, string: number, cents: number) => {
    const found: number[] = [];
    for (let time = from; time <= from + seconds + 1e-9; time += 0.01) {
      const tuned = check.push(time, { string, cents });
      if (tuned !== null) {
        found.push(tuned);
      }
    }
    return found;
  };

  test("a string is in tune once it stayed within reach for a moment", () => {
    const check = new TuningCheck(5);
    expect(hold(check, 0, TUNED_FOR - 0.1, 2, 3)).toEqual([]);
    expect(check.tuned[2]).toBe(false);
    expect(hold(check, 1, TUNED_FOR + 0.05, 2, 3)).toEqual([2]);
    expect(check.tuned).toEqual([false, false, true, false, false, false]);
    // It is found in tune once, whatever is heard of it afterwards.
    expect(hold(check, 3, 2, 2, -2)).toEqual([]);
    expect(hold(check, 6, 2, 2, 30)).toEqual([]);
    expect(check.tuned[2]).toBe(true);
  });

  test("a string that is off, or that drifts off in between, is not in tune", () => {
    const check = new TuningCheck(5);
    expect(hold(check, 0, 3, 0, 9)).toEqual([]);
    expect(hold(check, 4, TUNED_FOR / 2, 0, 2)).toEqual([]);
    check.push(4.5, { string: 0, cents: 12 });
    expect(hold(check, 4.6, TUNED_FOR / 2, 0, 2)).toEqual([]);
    // Silence in between starts the moment anew as well.
    check.push(5.2, null);
    expect(hold(check, 5.3, TUNED_FOR / 2, 0, 2)).toEqual([]);
    expect(check.tuned[0]).toBe(false);
  });

  test("the strings are tuned in any order, and all six make it done", () => {
    const check = new TuningCheck(5);
    let time = 0;
    for (const string of [5, 0, 3, 1, 4]) {
      expect(hold(check, time, 1, string, -4)).toEqual([string]);
      time += 2;
      expect(check.done).toBe(false);
    }
    expect(hold(check, time, 1, 2, 5)).toEqual([2]);
    expect(check.done).toBe(true);
  });

  test("another string heard in the middle starts its own moment", () => {
    const check = new TuningCheck(5);
    hold(check, 0, TUNED_FOR / 2, 1, 0);
    expect(hold(check, TUNED_FOR / 2 + 0.01, TUNED_FOR / 2 + 0.02, 4, 0)).toEqual([]);
    expect(check.tuned.some((one) => one)).toBe(false);
  });
});
