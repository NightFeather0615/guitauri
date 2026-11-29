/** Tempo mode over synthesized performances. */
import { describe, expect, test } from "vitest";
import { type TimedResult, type TimedTarget, TempoSession } from "../src/dsp/tempo";
import { DEFAULT_VERIFIER_OPTIONS } from "../src/dsp/verifier";
import { judgingFor } from "../src/app/settings";
import { StrumDetector } from "../src/dsp/strum";
import { beatKind, CLICK_SOUNDS, type ClickKind, clickSound, measureLatency, renderClick } from "../src/metronome";
import { analyze, CONDITIONS } from "./helpers";
import { pitchesOf, SHAPES, strum, synthesize, type SynthNote } from "./synth";

/**
 * Time in seconds from the beginning of a synthesized note to the frame that
 * reports its attack. In use, this is part of the calibrated latency.
 */
const DETECTION = 0.02;

function run(
  notes: SynthNote[],
  steps: TimedTarget[],
  duration: number,
  condition: { noise: number; highPass: number | undefined } = CONDITIONS[0],
  options = DEFAULT_VERIFIER_OPTIONS,
): TimedResult[] {
  const signal = synthesize(notes, { duration, ...condition });
  const session = new TempoSession(
    steps.map((step) => ({ ...step, time: step.time + DETECTION })),
    options,
  );
  analyze(signal, (frame) => {
    session.push(frame);
  });
  expect(session.done).toBe(true);
  return session.results as TimedResult[];
}

const SCALE = [48, 50, 52, 53, 55, 57, 59, 60];

/** One note per `gap` seconds, starting at 1 s. */
const steady = (pitches: number[], gap: number): TimedTarget[] =>
  pitches.map((midi, i) => ({ pitches: [midi], time: 1 + i * gap }));

describe.each(CONDITIONS)("tempo mode, $name", (condition) => {
  test("a scale played on the beat is hit throughout", () => {
    const steps = steady(SCALE, 0.5);
    const notes = steps.map((step) => ({ midi: step.pitches[0], start: step.time }));
    const results = run(notes, steps, 6, condition);
    for (const result of results) {
      expect(result.hit).toBe(true);
      expect(Math.abs(result.error ?? 1)).toBeLessThan(0.025);
    }
  });

  test("playing late or early shows in the error", () => {
    const steps = steady(SCALE, 0.5);
    // Every other note 80 ms late, the rest 60 ms early.
    const shifts = steps.map((_, i) => (i % 2 === 0 ? 0.08 : -0.06));
    const notes = steps.map((step, i) => ({ midi: step.pitches[0], start: step.time + shifts[i] }));
    const results = run(notes, steps, 6, condition);
    results.forEach((result, i) => {
      expect(result.hit).toBe(true);
      expect(Math.abs((result.error ?? 1) - shifts[i])).toBeLessThan(0.025);
    });
  });

  test("a note far off its time is a miss", () => {
    const steps = steady([48, 50, 52, 53], 1);
    // The third note comes 0.3 s late.
    const notes = steps.map((step, i) => ({
      midi: step.pitches[0],
      start: step.time + (i === 2 ? 0.3 : 0),
    }));
    const results = run(notes, steps, 6, condition);
    expect(results.map((r) => r.hit)).toEqual([true, true, false, true]);
    expect(results[2].heard).toBe(false);
  });

  test("a wrong note and a left-out note are misses of two kinds", () => {
    const steps = steady([48, 50, 52, 53, 55], 0.5);
    const notes: SynthNote[] = [
      { midi: 48, start: 1 },
      // A semitone off, then nothing at all.
      { midi: 51, start: 1.5 },
      { midi: 53, start: 2.5 },
      { midi: 55, start: 3 },
    ];
    const results = run(notes, steps, 5, condition);
    expect(results.map((r) => r.hit)).toEqual([true, false, false, true, true]);
    expect(results[1].heard).toBe(true);
    expect(results[2].heard).toBe(false);
  });

  test("a repeated note is hit once per pluck", () => {
    const steps = steady([55, 55, 55, 55], 0.5);
    // The third pluck is left out, while the string rings on.
    const notes = [0, 1, 3].map((i) => ({ midi: 55, start: steps[i].time, string: 3 }));
    const results = run(notes, steps, 4, condition);
    expect(results.map((r) => r.hit)).toEqual([true, true, false, true]);
  });

  test("eighth notes at 120 beats a minute are followed", () => {
    const steps = steady([...SCALE, ...SCALE.slice().reverse()], 0.25);
    // All on one string, each note ending the one before. With other
    // strings ringing on, the synthesized attacks are too faint at this
    // pace: the attack detector loses about one in four.
    const notes = steps.map((step) => ({ midi: step.pitches[0], start: step.time, string: 1 }));
    const results = run(notes, steps, 6, condition);
    expect(results.filter((r) => r.hit).length).toBe(results.length);
  });

  test("chords are judged in time as well", () => {
    const names = ["G", "G", "C", "D"];
    const steps = names.map((name, i) => ({ pitches: pitchesOf(SHAPES[name]), time: 1 + i }));
    // The C comes 0.1 s late; the D is strummed as a D minor.
    const notes = [
      ...strum(SHAPES.G, 1),
      ...strum(SHAPES.G, 2),
      ...strum(SHAPES.C, 3.1),
      ...strum(SHAPES.Dm, 4),
    ];
    const results = run(notes, steps, 6, condition);
    expect(results.map((r) => r.hit)).toEqual([true, true, true, false]);
    expect(Math.abs((results[2].error ?? 1) - 0.1)).toBeLessThan(0.025);
    expect(results[3].heard).toBe(true);
  });

  test("judged leniently, a chord without a string is a hit at the time of its strum", () => {
    const game = judgingFor("game").options;
    const once = (name: string, shape: readonly (number | null)[], at: number, options = game) =>
      run(strum(shape, at), [{ pitches: pitchesOf(SHAPES[name]), time: 1 }], 2.5, condition, options)[0];
    // G major without its fourth string, 0.1 s late.
    const muted = [43, 47, null, 55, 59, 67];
    expect(once("G", muted, 1.1, DEFAULT_VERIFIER_OPTIONS).hit).toBe(false);
    const late = once("G", muted, 1.1);
    expect(late.hit).toBe(true);
    // Told later than a whole chord is, but timed by when it was strummed.
    expect(Math.abs((late.error ?? 1) - 0.1)).toBeLessThan(0.025);
    // D major without its first string, on the beat.
    const bare = once("D", [null, null, 50, 57, 62, null], 1);
    expect(bare.hit).toBe(true);
    expect(Math.abs(bare.error ?? 1)).toBeLessThan(0.025);
    // D minor for D major is a wrong note, and heard as one.
    const minor = once("D", SHAPES.Dm, 1);
    expect([minor.hit, minor.heard]).toEqual([false, true]);
  });

  test("silence misses everything, without waiting long", () => {
    const steps = steady(SCALE, 0.5);
    const signal = synthesize([], { duration: 6, ...condition });
    const session = new TempoSession(steps, DEFAULT_VERIFIER_OPTIONS);
    analyze(signal, (frame) => {
      for (const result of session.push(frame)) {
        expect(result.hit).toBe(false);
        expect(result.decidedAt - steps[result.index].time).toBeLessThan(0.2);
      }
    });
    expect(session.done).toBe(true);
  });
});

/**
 * Clicks as the app plays them, twice a second, over faint noise. `share` is
 * how much of their loudness reaches the microphone.
 */
function clicks(kind: ClickKind, sound: string, share: number): Float32Array {
  const sampleRate = 48000;
  const signal = synthesize([], { duration: 3, noise: 0.001 });
  const click = renderClick(kind, sound, sampleRate);
  for (let beat = 0; beat < 5; beat++) {
    const begin = Math.round((0.3 + beat * 0.5) * sampleRate);
    for (let i = 0; i < click.length; i++) {
      signal[begin + i] += share * click[i];
    }
  }
  return signal;
}

/** When attacks are heard in `signal`, and how many strums. */
function heardIn(signal: Float32Array): { attacks: number[]; strums: number } {
  const attacks: number[] = [];
  const detector = new StrumDetector();
  let strums = 0;
  analyze(signal, (frame) => {
    if (frame.onset) {
      attacks.push(frame.time);
    }
    if (detector.push(frame) !== null) {
      strums++;
    }
  });
  return { attacks, strums };
}

const BEATS = ["accent", "group", "beat"] as const;

describe("clicks", () => {
  // As loud as from a speaker next to the microphone, and as from across
  // the room.
  const quiet = CLICK_SOUNDS.filter((sound) => sound.unheard);
  const loud = CLICK_SOUNDS.filter((sound) => !sound.unheard);

  test("one sound is for speakers, and the first is not it", () => {
    expect(CLICK_SOUNDS.map((sound) => sound.id)).toEqual(["classic", "woodblock", "rimshot", "soft", "cowbell", "high"]);
    expect(quiet.map((sound) => sound.id)).toEqual(["high"]);
    expect(CLICK_SOUNDS[0].unheard).toBe(false);
  });

  test.each(quiet.flatMap((sound) => BEATS.map((kind) => ({ sound: sound.id, kind }))))(
    "the $kind of the sound $sound is taken for neither an attack nor a strum",
    ({ sound, kind }) => {
      for (const share of [1, 0.1]) {
        expect(heardIn(clicks(kind, sound, share))).toEqual({ attacks: [], strums: 0 });
      }
    },
  );

  // Why they are for headphones: even faint, each click is an attack and a
  // strum to the app.
  test.each(loud.flatMap((sound) => BEATS.map((kind) => ({ sound: sound.id, kind }))))(
    "the $kind of the sound $sound is heard as playing would be",
    ({ sound, kind }) => {
      for (const share of [1, 0.03]) {
        const heard = heardIn(clicks(kind, sound, share));
        expect(heard.attacks).toHaveLength(5);
        expect(heard.strums).toBe(5);
      }
    },
  );

  test("the click for measuring latency is heard, also when faint", () => {
    for (const share of [0.7, 0.03]) {
      // Whatever sound the metronome has.
      const times = heardIn(clicks("cue", "high", share)).attacks;
      expect(times.length).toBe(5);
      times.forEach((time, beat) => {
        expect(time - (0.3 + beat * 0.5)).toBeGreaterThan(0);
        expect(time - (0.3 + beat * 0.5)).toBeLessThan(0.04);
      });
    }
  });
});

describe("the sounds of the metronome", () => {
  test.each(CLICK_SOUNDS)("$id is as long as its longest part, and no louder than it should be", (sound) => {
    for (const kind of BEATS) {
      const samples = renderClick(kind, sound.id, 48000);
      const longest = Math.max(...sound.voices[kind].map((part) => part.decay));
      expect(samples.length).toBe(Math.round(longest * 48000));
      const peak = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
      expect(peak).toBeGreaterThan(0.2);
      expect(peak).toBeLessThanOrEqual(0.7);
      // It ends in silence, not in a step.
      expect(Math.abs(samples[samples.length - 1])).toBeLessThan(0.001);
    }
  });

  test.each(CLICK_SOUNDS)("the first beat of a bar is the loudest of $id", (sound) => {
    const energy = (kind: (typeof BEATS)[number]) =>
      renderClick(kind, sound.id, 48000).reduce((sum, sample) => sum + sample * sample, 0);
    expect(energy("accent")).toBeGreaterThan(energy("group"));
    expect(energy("group")).toBeGreaterThan(energy("beat"));
  });

  test("a click is the same every time, noise and all", () => {
    expect(renderClick("accent", "rimshot", 44100)).toEqual(renderClick("accent", "rimshot", 44100));
  });

  test("a sound that is not known is the first one", () => {
    expect(clickSound("none such").id).toBe(CLICK_SOUNDS[0].id);
    expect(renderClick("beat", "none such", 48000)).toEqual(renderClick("beat", CLICK_SOUNDS[0].id, 48000));
  });

  test("bars of six, nine and twelve beats fall into groups of three", () => {
    const kinds = (beats: number) => Array.from({ length: beats }, (_, beat) => beatKind(beat, beats)[0]).join("");
    expect(kinds(4)).toBe("abbb");
    expect(kinds(3)).toBe("abb");
    expect(kinds(6)).toBe("abbgbb");
    expect(kinds(9)).toBe("abbgbbgbb");
    expect(kinds(12)).toBe("abbgbbgbbgbb");
    expect(kinds(5)).toBe("abbbb");
    // Counted on through the bars.
    expect(beatKind(6, 6)).toBe("accent");
    expect(beatKind(9, 6)).toBe("group");
  });
});

describe("measuring latency", () => {
  const scheduled = [1, 1.6, 2.2, 2.8, 3.4, 4, 4.6, 5.2];

  test("takes the median delay of the attacks that answer clicks", () => {
    // Two clicks go unanswered, one answer is an outlier, and one attack
    // belongs to no click.
    const delays = [0.12, 0.13, null, 0.11, 0.3, 0.12, null, 0.125];
    const attacks = scheduled.flatMap((click, i) => (delays[i] === null ? [] : [click + (delays[i] as number)]));
    const measured = measureLatency(scheduled, [0.2, ...attacks]);
    expect(measured?.heard).toBe(6);
    expect(measured?.latency).toBeCloseTo(0.1225);
    expect(measured?.spread).toBeLessThan(0.01);
  });

  test("gives up when too few clicks are answered", () => {
    expect(measureLatency(scheduled, [1.1, 1.7, 2.3, 2.9])).toBeNull();
  });

  test("counts an attack just ahead of its click", () => {
    const attacks = scheduled.map((click) => click - 0.02);
    expect(measureLatency(scheduled, attacks)?.latency).toBeCloseTo(-0.02);
  });
});

describe("legato in tempo", () => {
  test("a hammer-on counts without an attack", () => {
    const steps: TimedTarget[] = [
      { pitches: [55], time: 1 },
      { pitches: [57], time: 1.5, legato: true },
      { pitches: [55], time: 2 },
    ];
    const notes: SynthNote[] = [
      { midi: 55, start: 1, string: 3 },
      { midi: 57, start: 1.5, string: 3, legato: true },
      { midi: 55, start: 2, string: 3 },
    ];
    const results = run(notes, steps, 3.5);
    expect(results.map((r) => r.hit)).toEqual([true, true, true]);
    expect(results[1].error).toBeNull();
  });
});
