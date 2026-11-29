/** Strumming patterns, on synthesized strums and on recorded ones. */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  layOut,
  patternText,
  readPattern,
  STRUM_TOLERANCE,
  StrumDetector,
  StrumJudge,
  type StrumPattern,
} from "../src/dsp/strum";
import { analyze, chordNamed, CONDITIONS, shapeOf } from "./helpers";
import { type SynthNote, synthesize } from "./synth";
import { readWav } from "./wav";

function pattern(written: string, beats = 4): StrumPattern {
  const read = readPattern(written, beats);
  if (read === undefined) {
    throw new Error(`not a pattern: ${written}`);
  }
  return read;
}

/** Seconds from one string of a strum to the next: a strum over six strings takes 25 ms. */
const APART = 0.005;

/**
 * How loud the pick is on each string, next to the string itself. The
 * synthesizer's own attack is far softer than a pick on steel strings: with
 * this much, a chord strummed again after a beat at 80 brings about as much
 * that is new as it did in recordings of a real guitar.
 */
const PICK = 6.5;

/**
 * One strum of a chord: down over all its strings from the lowest, up over
 * the four highest from the top and a little softer, or the hand landing on
 * the strings, which stops them with a knock.
 */
function strumOf(chord: string, start: number, stroke: string): SynthNote[] {
  const shape = shapeOf(chordNamed(chord).frets);
  const strings = shape.flatMap((midi, i) => (midi === null ? [] : [{ midi, string: 6 - i }]));
  if (stroke === "X") {
    return [
      ...strings.map((one) => ({ ...one, start, amplitude: 0 })),
      { midi: 60, start, amplitude: 0.6, noiseOnly: true },
    ];
  }
  const order = stroke === "D" ? strings : strings.slice(-4).reverse();
  const amplitude = stroke === "D" ? 0.15 : 0.11;
  return order.flatMap((one, i) => [
    { ...one, start: start + i * APART, amplitude },
    { midi: 60, start: start + i * APART, amplitude: amplitude * PICK, noiseOnly: true },
  ]);
}

/** When the first place of a run is due, in seconds. */
const START = 0.5;

describe("a pattern as it is written", () => {
  test("one character to a place, the places sharing the beats", () => {
    expect(pattern("D-DU-UDU")).toEqual({ strokes: ["D", "-", "D", "U", "-", "U", "D", "U"], beats: 4 });
    expect(patternText(pattern("d-du-udu"))).toBe("D-DU-UDU");
    expect(pattern("DDDD").strokes).toHaveLength(4);
    expect(pattern("D-DUXUDU").strokes[4]).toBe("X");
    // Six eighths to a bar, counted in eighths; and sixteenths in four four.
    expect(pattern("D--DUD", 6).beats).toBe(6);
    expect(pattern("D-DUD-DUD-DUD-DU").strokes).toHaveLength(16);
  });

  test("anything else is not a pattern", () => {
    for (const [written, beats] of [
      ["", 4],
      ["----", 4],
      ["D-DU-UD", 4],
      ["DUDA", 4],
      ["D D ", 4],
      // Five places to a beat are more than a hand keeps up with.
      ["DUDUDUDUDUDUDUDUDUDU", 4],
      ["DUDU", 0],
      ["DUDU", 13],
      ["DUD", 1.5],
    ] as const) {
      expect(readPattern(written, beats), `${written} in ${beats}`).toBeUndefined();
    }
  });

  test("the strokes of a run are laid out bar after bar", () => {
    // At 120 beats a minute an eighth note lasts a quarter of a second.
    expect(layOut(pattern("D-DU", 2), 120, 2, 10)).toEqual([
      { place: 0, time: 10 },
      { place: 2, time: 10.5 },
      { place: 3, time: 10.75 },
      { place: 4, time: 11 },
      { place: 6, time: 11.5 },
      { place: 7, time: 11.75 },
    ]);
    expect(layOut(pattern("D--D-U", 6), 180, 1, 0).map((one) => one.time.toFixed(3))).toEqual(["0.000", "1.000", "1.667"]);
  });
});

describe("strums laid against a pattern", () => {
  // Eighths at 120 beats a minute: strokes at 1, 1.5 and 1.75 s.
  const due = layOut(pattern("D-DU", 2), 120, 1, 1);

  test("a strum counts for the stroke whose window it falls into, with how far off it was", () => {
    const judge = new StrumJudge(due, 0.08);
    judge.strum(1.02);
    judge.strum(1.47);
    judge.strum(1.75);
    expect(judge.advance(2)).toMatchObject([
      { place: 0, hit: true },
      { place: 2, hit: true },
      { place: 3, hit: true },
    ]);
    expect(judge.results.map((result) => Math.round((result.error ?? 0) * 1000))).toEqual([20, -30, 0]);
    expect(judge.extras).toEqual([]);
    expect(judge.done).toBe(true);
  });

  test("a stroke without a strum is missed, and a strum without a stroke is one too many", () => {
    const judge = new StrumJudge(due, 0.08);
    judge.strum(1);
    // Struck where the hand was to pass over the strings.
    judge.strum(1.25);
    // Twice on one stroke.
    judge.strum(1.74);
    judge.strum(1.79);
    judge.advance(3);
    expect(judge.results.map((result) => result.hit)).toEqual([true, false, true]);
    expect(judge.extras).toEqual([1.25, 1.79]);
  });

  test("of two strums on one stroke the nearer is the stroke, whichever came first", () => {
    const judge = new StrumJudge(due, 0.12);
    // A sound a tenth of a second early, then the strum itself.
    judge.strum(1.4);
    judge.strum(1.51);
    // The strum itself, then a sound after it.
    judge.strum(1.76);
    judge.strum(1.85);
    judge.advance(3);
    expect(judge.results.map((result) => Math.round((result.error ?? NaN) * 1000))).toEqual([NaN, 10, 10]);
    expect(judge.extras).toEqual([1.4, 1.85]);
  });

  test("strokes are decided as time passes, not before", () => {
    const judge = new StrumJudge(due, 0.08);
    expect(judge.advance(1.05)).toEqual([]);
    judge.strum(1.07);
    expect(judge.advance(1.1).map((result) => result.place)).toEqual([0]);
    expect(judge.advance(1.7).map((result) => [result.place, result.hit])).toEqual([[2, false]]);
    expect(judge.done).toBe(false);
  });

  test("strokes closer than twice the tolerance share the time between them", () => {
    // Sixteenths at 120: an eighth of a second apart, less than 2 × 0.08.
    const close = layOut(pattern("DUDU", 1), 120, 1, 0);
    const judge = new StrumJudge(close, 0.08);
    judge.strum(0.06);
    judge.strum(0.07);
    judge.advance(1);
    expect(judge.results.map((result) => result.hit)).toEqual([true, true, false, false]);
    expect(Math.round((judge.results[1].error ?? 0) * 1000)).toBe(-55);
  });
});

describe.each(CONDITIONS)("hearing strums, $name", ({ noise, highPass }) => {
  /** Plays `bars` bars of what is `played` and judges them against `asked`. */
  const play = (chord: string, played: string, bpm: number, { asked = played, beats = 4, bars = 2, late = 0 } = {}) => {
    const due = layOut(pattern(asked, beats), bpm, bars, START);
    const each = (60 / bpm) * (beats / played.length);
    const notes: SynthNote[] = [];
    for (let place = 0; place < bars * played.length; place++) {
      const stroke = played[place % played.length];
      if (stroke !== "-") {
        notes.push(...strumOf(chord, START + late + place * each, stroke));
      }
    }
    const signal = synthesize(notes, { duration: START + bars * played.length * each + 0.6, noise, highPass });
    const detector = new StrumDetector();
    const judge = new StrumJudge(due, STRUM_TOLERANCE);
    analyze(signal, (frame) => {
      const began = detector.push(frame);
      if (began !== null) {
        judge.strum(began);
      }
      judge.advance(frame.time - detector.lag);
    });
    judge.advance(Infinity);
    const hits = judge.results.filter((result) => result.hit);
    const errors = hits.map((result) => (result.error ?? 0) * 1000);
    return {
      strokes: due.length,
      hits: hits.length,
      extras: judge.extras.length,
      bias: Math.round(errors.reduce((sum, one) => sum + one, 0) / Math.max(1, errors.length)),
    };
  };

  test.each([
    ["G", "D-DU-UDU"],
    ["G", "DUDUDUDU"],
    ["A", "DDDDDDDD"],
    ["E", "D-DUDU--"],
    ["C", "D---D-DU"],
  ])("%s strummed as %s is heard stroke by stroke from 60 to 120 beats a minute", (chord, written) => {
    for (const bpm of [60, 90, 120]) {
      const { strokes, hits, extras } = play(chord, written, bpm, { bars: 4 });
      // Up to 90 one strum in twenty may go unheard. Faster, the strings
      // of the strum before ring so loud that a strum brings little that
      // is new, and one in five may. None is made up.
      expect(hits, `${bpm} BPM`).toBeGreaterThanOrEqual(Math.ceil(strokes * (bpm > 90 ? 0.8 : 0.95)));
      expect(extras, `${bpm} BPM`).toBeLessThanOrEqual(1);
    }
  });

  test("strums are heard a little after they begin, and as much later as they are played", () => {
    // A strum is heard in the hop its first strings sound in, and the time of a hop is its end.
    for (const bpm of [60, 100]) {
      const { bias } = play("G", "D-DU-UDU", bpm);
      expect(bias).toBeGreaterThan(0);
      expect(bias).toBeLessThan(60);
    }
    const onTime = play("G", "D-D-D-D-", 80).bias;
    const late = play("G", "D-D-D-D-", 80, { late: 0.03 }).bias - onTime;
    expect(late).toBeGreaterThan(20);
    expect(late).toBeLessThan(40);
  });

  test("a pattern in six eight is followed", () => {
    const { strokes, hits, extras } = play("Am", "D--DUD", 180, { beats: 6 });
    expect([hits, extras]).toEqual([strokes, 0]);
  });

  test("strumming where the pattern has none is one too many each time", () => {
    // Every eighth is strummed where every other is asked for.
    const { strokes, hits, extras } = play("G", "DUDUDUDU", 80, { asked: "D-D-D-D-" });
    expect(hits).toBe(strokes);
    expect(extras).toBeGreaterThanOrEqual(7);
  });

  test("leaving strums out is a miss each time", () => {
    const { strokes, hits, extras } = play("G", "D---D---", 80, { asked: "D-DUD-DU" });
    expect(strokes).toBe(12);
    expect(hits).toBe(4);
    expect(extras).toBe(0);
  });

  test("a strum on muted strings is a strum", () => {
    const { strokes, hits } = play("C", "D-DUXUDU", 80);
    expect(hits).toBeGreaterThanOrEqual(strokes - 1);
  });

  test("ringing strings and silence are not strums", () => {
    // One strum, left to ring for six seconds.
    const signal = synthesize(strumOf("E", 0.5, "D"), { duration: 6.5, noise, highPass });
    const detector = new StrumDetector();
    let heard = 0;
    analyze(signal, (frame) => {
      heard += detector.push(frame) === null ? 0 : 1;
    });
    expect(heard).toBe(1);
    // A minute of the noise of a room, at the two levels and four times louder.
    const quiet = synthesize([], { duration: 60, noise: noise * 4, highPass });
    const idle = new StrumDetector();
    let made = 0;
    analyze(quiet, (frame) => {
      made += idle.push(frame) === null ? 0 : 1;
    });
    expect(made).toBe(0);
  });
});

/**
 * Runs of the app, strummed on a real guitar and exported as samples: a
 * strum on every beat at 80, in the last one the third of each bar on
 * muted strings. The times are where each strum comes down on the strings,
 * as the level of the recording shows it.
 */
const RECORDED = [
  {
    file: "strum-DDDD-80_20261128-105811",
    // The player stops and starts again three times.
    strums: [3.82, 4.57, 5.23, 6.08, 6.82, 7.55, 8.32, 9.76, 10.56, 11.25, 12.71, 13.47, 14.14],
    // The run is stopped there, by a click of the mouse.
    until: 15,
  },
  {
    file: "strum-DDDD-80_20261128-105835",
    // Between 15.22 and 16.75 a strum barely touches the strings: it may be heard or not.
    strums: [
      3.63, 4.31, 4.98, 5.7, 6.44, 7.11, 7.85, 8.59, 9.39, 10.11, 10.87, 11.59, 12.35, 13.09, 13.85, 14.55, 15.24,
      16.77, 17.51, 18.31, 19.07,
    ],
    until: 21,
  },
  {
    file: "strum-DDXD-80_20261128-113705",
    strums: [
      3.52, 4.23, 4.94, 5.69, 6.44, 7.13, 7.87, 8.63, 9.38, 10.1, 10.83, 11.61, 12.42, 13.17, 13.91, 14.65, 15.43,
      16.16, 16.93, 17.64, 18.39, 19.19, 19.95, 20.76, 21.56, 22.25, 23.0, 23.77, 24.57, 25.16, 25.92, 26.67,
    ],
    // One more strum on the beat after the last bar, as the player comes to rest.
    until: 27.3,
  },
];

/**
 * Two more runs, with strums up: a place of the pattern on every beat at
 * 80, so that the strums are 0.75 s apart. `off` are the strokes whose
 * strum came more than the tolerance from its click, which is the
 * player's doing.
 */
const WITH_UPS = [
  { file: "strum-D_DU_DU_-80_20261129-111649", until: 53.5, off: [3, 4, 20, 33] },
  { file: "strum-DXDUXDUX-80_20261129-111501", until: 54, off: [0, 37, 61] },
];

/** The recordings are not part of the repository. Without them, this is skipped. */
const present = [...RECORDED, ...WITH_UPS].every(({ file }) => existsSync(`test/fixtures/${file}.wav`));

describe.skipIf(!present)("hearing strums on a real guitar", () => {
  const heardIn = (file: string, until: number) => {
    const { samples, sampleRate } = readWav(`test/fixtures/${file}.wav`);
    const detector = new StrumDetector();
    const heard: number[] = [];
    analyze(
      samples,
      (frame) => {
        const began = detector.push(frame);
        // The first second is the run being started.
        if (began !== null && began > 1 && began < until) {
          heard.push(began);
        }
      },
      sampleRate,
    );
    return heard;
  };

  test.each(RECORDED)("every strum of $file is heard once, and nothing else", ({ file, strums, until }) => {
    const heard = heardIn(file, until).filter((time) => time < 15.5 || time > 16.5 || !file.endsWith("105835"));
    expect(heard).toHaveLength(strums.length);
    for (const [i, time] of heard.entries()) {
      expect(Math.abs(time - strums[i]), `strum at ${strums[i]}`).toBeLessThan(0.02);
    }
  });

  test("a sound before a strum does not take its stroke", () => {
    // When this run was made a faint sound at 5.48 s took the stroke due
    // at 5.6 s, and the strum itself at 5.7 s was one too many.
    const { file, until } = RECORDED[1];
    const report = JSON.parse(readFileSync(`test/fixtures/${file}.json`, "utf8"));
    const due = layOut(pattern(report.pattern, report.beats), report.bpm, report.bars, report.beginsAtSeconds);
    const judge = new StrumJudge(due, STRUM_TOLERANCE);
    for (const time of heardIn(file, until)) {
      if (time >= report.beginsAtSeconds - STRUM_TOLERANCE) {
        judge.strum(time);
      }
    }
    judge.advance(until);
    const errors = judge.results.map((result) => (result.error === null ? null : Math.round(result.error * 1000)));
    // The player comes in late and finds the beat by the fourth stroke.
    expect(errors.slice(0, 4)).toEqual([null, null, null, 101]);
    // From the sixth stroke to the fifteenth every strum is within 45 ms.
    for (const error of errors.slice(5, 15)) {
      expect(Math.abs(error ?? Infinity)).toBeLessThan(45);
    }
    // Every strum that took no stroke was far from one: none is a sound that is no strum.
    expect(judge.extras.map((time) => time.toFixed(1))).toEqual(["3.6", "4.3", "5.0"]);
  });

  test("a run with strums on muted strings is followed stroke by stroke", () => {
    const { file, until } = RECORDED[2];
    const report = JSON.parse(readFileSync(`test/fixtures/${file}.json`, "utf8"));
    const due = layOut(pattern(report.pattern, report.beats), report.bpm, report.bars, report.beginsAtSeconds);
    const judge = new StrumJudge(due, STRUM_TOLERANCE);
    for (const time of heardIn(file, until)) {
      judge.strum(time);
    }
    judge.advance(until + 1);
    // Every strum is heard; one came a little more than the tolerance early.
    const missed = judge.results.filter((result) => !result.hit).map((result) => result.place);
    expect(judge.results).toHaveLength(32);
    expect(missed).toEqual([10]);
    expect(judge.extras.map((time) => time.toFixed(2))).toEqual(["10.83"]);
  });

  /** A run as the app would judge it now, with the stroke of each result and the strums that were heard. */
  const judged = (file: string, until: number) => {
    const report = JSON.parse(readFileSync(`test/fixtures/${file}.json`, "utf8"));
    const read = pattern(report.pattern, report.beats);
    const due = layOut(read, report.bpm, report.bars, report.beginsAtSeconds);
    const judge = new StrumJudge(due, STRUM_TOLERANCE);
    const heard = heardIn(file, until).filter((time) => time >= report.beginsAtSeconds - STRUM_TOLERANCE);
    for (const time of heard) {
      judge.strum(time);
    }
    judge.advance(until + 1);
    const strokes = judge.results.map((result, at) => ({
      at,
      stroke: read.strokes[due[at].place % read.strokes.length],
      time: due[at].time,
      hit: result.hit,
    }));
    return { strokes, heard };
  };

  test.each(WITH_UPS)("every strum down and up of $file is heard", ({ file, until, off }) => {
    const { strokes, heard } = judged(file, until);
    expect(strokes.filter(({ stroke }) => stroke === "U")).toHaveLength(16);
    const missed = strokes.filter(({ stroke, hit }) => stroke !== "X" && !hit);
    expect(missed.map(({ at }) => at)).toEqual(off);
    // Where the player was off, the strum is heard all the same, a little further from the click.
    for (const at of off) {
      const nearest = Math.min(...heard.map((time) => Math.abs(time - strokes[at].time)));
      expect(nearest, `stroke ${at}`).toBeGreaterThan(STRUM_TOLERANCE);
      expect(nearest, `stroke ${at}`).toBeLessThan(0.25);
    }
  });

  test("a chord that rings on over a stroke is not taken for a strum", () => {
    // In this run the recording holds no sound where the strums on muted
    // strings are due, but for the first: the chord before rings on.
    const { file, until } = WITH_UPS[1];
    const muted = judged(file, until).strokes.filter(({ stroke }) => stroke === "X");
    expect(muted).toHaveLength(24);
    expect(muted.filter(({ hit }) => hit).map(({ at }) => at)).toEqual([1]);
  });
});
