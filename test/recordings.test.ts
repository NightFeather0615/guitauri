/**
 * Replays recordings of a real guitar from `test/fixtures/`. Each one is
 * labelled with what sounds when, found with `inspect.test.ts`.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { Analyzer } from "../src/dsp/analyzer";
import { ChangeCounter } from "../src/dsp/changes";
import { midiToName } from "../src/dsp/notes";
import { WaitModeSession } from "../src/dsp/session";
import { TempoSession, type TimedTarget } from "../src/dsp/tempo";
import { DEFAULT_VERIFIER_OPTIONS, type Target } from "../src/dsp/verifier";
import { judgingFor } from "../src/app/settings";
import { later } from "./helpers";
import { pitchesOf, SHAPES } from "./synth";
import { readWav, type Recording } from "./wav";

/** Something that sounds in a recording. */
interface Sound {
  /** When it begins, in seconds. */
  at: number;
  /** The MIDI notes that sound. */
  pitches: number[];
  /**
   * Whether a step asking for exactly these notes should accept it. False
   * for a chord with a muted or missing string, or a wrong note among the
   * right ones.
   */
  good?: boolean;
  /**
   * Whether a step may also pass this by: a pluck with no attack to speak
   * of, drowned by a louder string.
   */
  faint?: boolean;
  /**
   * For a chord that is not good: the shapes it passes for when judged
   * leniently, which lets strings off that do not sound.
   */
  lenient?: string[];
}

interface Labelled {
  name: string;
  /** File name in `test/fixtures/`, without extension. */
  file: string;
  sounds: Sound[];
  /** The exercise, when no exported JSON lies next to the audio. */
  steps?: Target[];
}

const notes = (...list: [number, number][]): Sound[] =>
  list.map(([at, midi]) => ({ at, pitches: [midi] }));

const chord = (at: number, shape: string, good = true): Sound => ({
  at,
  pitches: pitchesOf(SHAPES[shape]),
  good,
});

/**
 * A strum of a shape with a string that hardly sounds, and nothing else
 * wrong. Where that string is the third of the chord, what is left is as
 * much the chord `also`: D major without its first string is D minor without
 * it.
 */
const lacking = (at: number, shape: string, ...also: string[]): Sound => ({
  ...chord(at, shape, false),
  lenient: [shape, ...also],
});

/** A strum of something that is none of the shapes. */
const other = (at: number): Sound => ({ at, pitches: [], good: false });

// All recordings are of one acoustic guitar on 2026-11-27: into a HyperX
// SoloCast on a desk, and into the built-in microphone of a phone, where the
// level is some 15 to 20 dB lower. The player is a beginner at chords, so the
// chord recordings hold many strums that are rightly turned down.

/** Single notes, every one of them plucked. */
const PLUCKED: Labelled[] = [
  {
    // The first 6.6 s are room and handling noise up to -19 dBFS. The high E
    // at 11.04 s is faint under the ringing B string.
    name: "open strings after six seconds of noise",
    file: "open-strings-solocast-1",
    steps: [40, 45, 50, 55, 59, 64, 64, 59, 55, 50, 45, 40].map((midi) => ({ pitches: [midi] })),
    sounds: [
      ...notes([6.677, 40], [7.563, 45], [8.395, 50], [9.184, 55], [10.133, 59]),
      { at: 11.04, pitches: [64], faint: true },
      ...notes(
        [12.459, 64], [13.397, 64], [14.251, 59], [15.168, 55], [16.021, 50], [16.96, 45],
        [17.813, 40],
      ),
    ],
  },
  {
    name: "open strings",
    file: "open-strings_20261127-090807",
    sounds: notes(
      [2.635, 40], [3.371, 45], [3.957, 50], [4.523, 55], [5.109, 59], [5.792, 64],
      [6.965, 64], [7.552, 59], [8.096, 55], [8.629, 50], [9.173, 45], [9.739, 40],
    ),
  },
  {
    // The fretting finger lands 0.2 to 0.4 s before the pluck at steps 2, 4
    // and 13, and sounds the note quietly. Only the plucks are listed.
    name: "C major scale",
    file: "c-major-scale_20261127-090828",
    sounds: notes(
      [3.381, 48], [5.099, 50], [6.165, 52], [7.232, 53], [8.405, 55], [9.728, 57], [11.051, 59],
      [12.149, 60], [13.728, 60], [14.891, 59], [16.757, 57], [17.941, 55], [19.093, 53],
      [20.256, 52], [21.504, 50], [22.688, 48],
    ),
  },
  {
    // On the fifth string the finger for the next fret lands while the
    // string still rings: a hammer-on to B2 and C3, each 0.3 s before its
    // pluck.
    name: "chromatic run on the low strings",
    file: "low-chromatic_20261127-090900",
    sounds: notes(
      [2.741, 40], [3.872, 41], [4.96, 42], [6.123, 43], [7.264, 44], [8.544, 45],
      [10.624, 46], [11.893, 47], [13.152, 48], [15.648, 49], [17.952, 50], [19.531, 51],
    ),
  },
  {
    name: "open strings, phone",
    file: "open-strings_20261127-113408",
    sounds: notes(
      [4.245, 40], [4.832, 45], [5.525, 50], [6.219, 55], [8.384, 59], [9.28, 64],
      [10.165, 64], [10.677, 59], [11.243, 55], [11.787, 50], [13.611, 45], [14.315, 40],
    ),
  },
  {
    name: "repeated notes",
    file: "repeated-notes_20261127-090935",
    sounds: notes(
      [5.099, 55], [5.611, 55], [6.123, 55], [6.656, 55], [7.147, 40], [7.648, 40],
      [8.203, 40], [8.832, 40], [9.707, 60], [10.24, 60], [10.763, 60], [11.285, 60],
    ),
  },
];

/** Hammer-ons and pull-offs, with three wrong notes before step 7. */
const LEGATO: Labelled = {
  name: "hammer-ons and pull-offs",
  file: "legato_20261127-091155",
  sounds: notes(
    [4.704, 55], [5.12, 57], [8.875, 57], [9.355, 55],
    [18.955, 64], [20.213, 66],
    // Wrong string, wrong fret, wrong fret, then the F sharp.
    [23.008, 55], [24.416, 64], [26.805, 65], [28.416, 66], [29.653, 64],
    [35.499, 50], [36.27, 52], [38.731, 52], [39.232, 50],
  ),
};

/**
 * Open chords, strummed once or several times each. Strums marked false had
 * a string that hardly sounds, 25 dB or more below the loudest: the first
 * string in the D and D minor shapes, and once the second string in A minor.
 * Or, in the recordings of chord changes, what the comments say.
 *
 * Strums that are neither clearly right nor clearly wrong are left out, and
 * so is fumbling between the chords.
 */
const CHORDS: Labelled[] = [
  {
    name: "open chords",
    file: "open-chords_20261127-091714",
    sounds: [
      chord(5.952, "Em"),
      chord(11.915, "G"),
      chord(20.288, "C"),
      lacking(26.805, "D", "Dm"),
      lacking(31.765, "D", "Dm"),
      lacking(43.936, "Am", "A"),
      chord(52.235, "E"),
      chord(61.248, "A"),
      chord(68.768, "Dm"),
    ],
  },
  {
    // The D at 38.2 s is left out: its first string is 21 dB down, which is
    // neither clearly there nor clearly muted.
    name: "open chords, phone",
    file: "open-chords_20261127-113439",
    sounds: [
      chord(5.099, "Em"),
      chord(13.28, "G"),
      chord(21.323, "C"),
      lacking(28.896, "D", "Dm"),
      chord(49.877, "Am"),
      chord(59.179, "E"),
      chord(66.923, "A"),
      lacking(75.115, "Dm", "D"),
      lacking(81.739, "Dm", "D"),
      lacking(88.651, "Dm", "D"),
    ],
  },
  {
    // The first G has its fifth string a fret too high, and dies away. The
    // strums at 32 and 35 s are the C shape one string over, F major 7. The
    // D at 63.3 s is mostly a knock on the guitar. The D at 127.7 s catches
    // the open A string as well, which is let pass.
    // In the G at 9.6 s the first string does not sound at all, which cannot
    // be told: the G of the third string has its octave.
    name: "chord changes, first take",
    file: "chord-changes_20261127-230548",
    sounds: [
      chord(2.4, "G", false),
      chord(6.54, "G"),
      chord(9.62, "G"),
      other(32.25),
      other(35.45),
      chord(49.34, "C"),
      chord(50.98, "C"),
      chord(63.32, "D", false),
      chord(77.57, "D"),
      chord(79.11, "D"),
      chord(91.87, "G"),
      chord(100.22, "Em"),
      chord(112.47, "Am"),
      chord(127.7, "D"),
      chord(130.45, "D"),
      chord(142.75, "G"),
      chord(145.57, "G"),
    ],
  },
  {
    // At 61.7 s an F, at 86.1 s the D shape a fret too high. The C at 72.8 s
    // has the open second string, a B, in place of the C on its first fret.
    // The G at 114.8 s lacks the sixth string and has the first string open,
    // which hardly shows a third of a second on: judged leniently, it passes.
    name: "chord changes, second take",
    file: "chord-changes_20261127-231001",
    sounds: [
      chord(44.21, "G"),
      chord(46.18, "G"),
      other(61.69),
      chord(70.26, "C"),
      chord(72.79, "C", false),
      chord(75.57, "C"),
      other(86.12),
      chord(99.21, "D"),
      chord(102.49, "D"),
      lacking(114.75, "G"),
      chord(118.74, "G"),
      chord(124.37, "Em"),
      chord(130.94, "Am"),
      chord(140.59, "D"),
      chord(147.37, "G"),
      chord(150.02, "G"),
    ],
  },
  {
    // As the player noted, the first two G chords were strummed without
    // fretting the first string, so it sounds E, not G. The D at 35.8 s has
    // a muted first string; the strum at 77.2 s has several wrong frets.
    name: "chord changes, third take",
    file: "chord-changes_20261127-231629",
    sounds: [
      chord(9.02, "G", false),
      chord(11.2, "G", false),
      chord(25.16, "C"),
      chord(27.08, "C"),
      lacking(35.77, "D", "Dm"),
      chord(37.6, "D"),
      chord(38.63, "D"),
      chord(54.03, "G"),
      chord(59.75, "Em"),
      chord(67.24, "Am"),
      other(77.17),
      chord(86.42, "D"),
      chord(95.77, "G"),
      chord(98.78, "G"),
    ],
  },
  {
    // The A at 18.6 s hardly sounds its fifth and second strings, and has a
    // partial next to a note of the chord that lasts; the one at 21.3 s has
    // the second string a fret too high, a D. The A at 41.1 s is
    // left out: its fourth string dies away within a tenth of a second.
    name: "chords a finger apart, first take",
    file: "similar-chords_20261127-231254",
    sounds: [
      chord(3.0, "E"),
      chord(4.37, "Em"),
      chord(6.81, "E"),
      chord(8.11, "Em"),
      chord(18.61, "A", false),
      other(21.29),
      chord(45.39, "Am"),
      chord(47.1, "A"),
      chord(49.72, "Am"),
      chord(73.82, "D"),
      chord(76.68, "Dm"),
      chord(79.32, "D"),
      chord(81.33, "Dm"),
    ],
  },
  {
    // Before 44 s the fingers are on the wrong strings. At 66.1 and 68.4 s
    // the fourth string is a fret too high in the A minor, an F. The strum
    // at 34.7 s is an A without its third: the second string is open, and
    // was ringing before, so that it is not taken for part of the strum.
    name: "chords a finger apart, second take",
    file: "similar-chords_20261127-231439",
    sounds: [
      other(15.49),
      other(28.5),
      other(30.09),
      other(31.32),
      { ...other(34.74), lenient: ["A"] },
      chord(44.51, "E"),
      chord(46.28, "Em"),
      chord(47.53, "E"),
      chord(50.78, "Em"),
      chord(63.35, "A"),
      other(66.11),
      other(68.42),
      chord(74.66, "Am"),
      chord(76.75, "A"),
      chord(79.1, "Am"),
      chord(91.2, "D"),
      chord(94.2, "Dm"),
      chord(96.58, "D"),
      chord(99.29, "Dm"),
    ],
  },
];

/**
 * The recordings are not part of the repository. Without them, everything
 * here is skipped.
 */
const present = [...PLUCKED, LEGATO, ...CHORDS].every(({ file }) =>
  existsSync(`test/fixtures/${file}.wav`),
);
const withRecordings = describe.skipIf(!present);

const recordings = new Map<string, Recording>();

function load(file: string): Recording {
  let recording = recordings.get(file);
  if (recording === undefined) {
    recording = readWav(`test/fixtures/${file}.wav`);
    recordings.set(file, recording);
  }
  return recording;
}

function stepsOf({ file, steps }: Labelled): Target[] {
  const path = `test/fixtures/${file}.json`;
  return steps ?? (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")).steps : []);
}

/**
 * Runs one session per list of targets over a recording, or over the part
 * from `from` to `to`. The sessions hear the same audio in a single pass,
 * since analysing it is what takes the time.
 */
function replay(
  file: string,
  exercises: Target[][],
  from = 0,
  to = Infinity,
  options = DEFAULT_VERIFIER_OPTIONS,
): WaitModeSession[] {
  const { sampleRate, samples } = load(file);
  const analyzer = new Analyzer(sampleRate);
  const sessions = exercises.map((targets) => new WaitModeSession(targets, options));
  const hop = analyzer.hopSize;
  const first = Math.max(0, Math.round((from * sampleRate) / hop) * hop);
  const last = Math.min(samples.length, to * sampleRate);
  for (let i = first; i + hop <= last; i += hop) {
    const frame = analyzer.push(samples.subarray(i, i + hop));
    // Report times on the clock of the whole recording.
    const timed = later(frame, first / sampleRate);
    for (const session of sessions) {
      session.push(timed);
    }
  }
  return sessions;
}

/** Calls `compute` once, on first use. */
function once<T>(compute: () => T): () => T {
  let value: { result: T } | undefined;
  return () => (value ??= { result: compute() }).result;
}

const same = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((pitch, i) => pitch === b[i]);

const names = (pitches: readonly number[]) => pitches.map(midiToName).join(" ");

/** Seconds after a sound begins within which a step may be accepted on it. */
const WINDOW = 0.35;

withRecordings.each([...PLUCKED, LEGATO])("$name", (labelled) => {
  const { file, sounds } = labelled;
  const steps = stepsOf(labelled);

  test("every step is accepted on a sounding of its note, in order", { timeout: 60000 }, () => {
    const [session] = replay(file, [steps]);
    const log = session.results
      .map((r) => `${names(steps[r.index].pitches)}@${r.acceptedAt.toFixed(3)} ${r.via}`)
      .join(", ");
    expect(session.done, log).toBe(true);
    let next = 0;
    for (const result of session.results) {
      const match = sounds.findIndex(
        (sound, i) =>
          i >= next &&
          same(sound.pitches, steps[result.index].pitches) &&
          result.acceptedAt > sound.at &&
          result.acceptedAt < sound.at + WINDOW,
      );
      expect(match, `step ${result.index + 1} in ${log}`).toBeGreaterThanOrEqual(0);
      next = match + 1;
    }
  });
});

// Tempo mode, with the beat laid where the notes were played: each is then a
// hit close to its time. A verifier that has only just begun to listen must
// judge as one that heard everything before.
withRecordings.each([...PLUCKED, LEGATO])("$name", (labelled) => {
  const { file, sounds } = labelled;
  const steps = stepsOf(labelled);

  test("in tempo mode every sounding in order is a hit", { timeout: 60000 }, () => {
    // The soundings that the steps are played on, leaving out wrong notes.
    const timed: TimedTarget[] = [];
    let next = 0;
    for (const step of steps) {
      const match = sounds.findIndex(
        (sound, i) => i >= next && !sound.faint && same(sound.pitches, step.pitches),
      );
      expect(match).toBeGreaterThanOrEqual(0);
      timed.push({ ...step, time: sounds[match].at });
      next = match + 1;
    }
    const { sampleRate, samples } = load(file);
    const analyzer = new Analyzer(sampleRate);
    const session = new TempoSession(timed, DEFAULT_VERIFIER_OPTIONS);
    const hop = analyzer.hopSize;
    for (let i = 0; i + hop <= samples.length; i += hop) {
      session.push(analyzer.push(samples.subarray(i, i + hop)));
    }
    const log = session.results
      .map((r, i) => `${names(steps[i].pitches)}:${r?.hit ? (r.error ?? 0).toFixed(3) : "miss"}`)
      .join(", ");
    for (const result of session.results) {
      expect(result?.hit, log).toBe(true);
      expect(Math.abs(result?.error ?? 0), log).toBeLessThan(0.03);
    }
  });
});

// Waiting for one plucked note only: noise, other notes, and fingers landing
// on the fretboard ahead of the pluck must all leave it waiting.
withRecordings.each(PLUCKED)("$name", ({ file, sounds }) => {
  const pitches = [...new Set(sounds.map((sound) => sound.pitches[0]))];
  const sessions = once(() => replay(file, pitches.map((midi) => [{ pitches: [midi] }])));
  test.each(pitches)("MIDI %i is not accepted before it is first plucked", { timeout: 60000 }, (midi) => {
    const plucks = sounds.filter((sound) => sound.pitches[0] === midi);
    const session = sessions()[pitches.indexOf(midi)];
    expect(session.results.length).toBe(1);
    // On the first pluck of the note, or the next if that one is faint.
    const accepted = session.results[0].acceptedAt;
    const on = plucks.findIndex((pluck) => accepted > pluck.at && accepted < pluck.at + WINDOW);
    expect(on, `accepted at ${accepted.toFixed(3)}`).toBeGreaterThanOrEqual(0);
    expect(plucks.slice(0, on).every((pluck) => pluck.faint)).toBe(true);
  });
});

withRecordings.each(CHORDS)("$name", ({ file, sounds }) => {
  const shapes = Object.keys(SHAPES);
  // Each strum on its own, heard from two seconds before it until the next
  // one, by one session per chord shape. Each session waits for its chord
  // several times over, as the strum before may be the same chord.
  const heardAs = (sound: Sound) => {
    const next = sounds[sounds.indexOf(sound) + 1]?.at ?? Infinity;
    return replay(
      file,
      shapes.map((shape) => Array<Target>(4).fill({ pitches: pitchesOf(SHAPES[shape]) })),
      sound.at - 2,
      Math.min(sound.at + 0.9, next),
    );
  };

  test.each(sounds)("the strum at $at s is judged as it was played", { timeout: 60000 }, (sound) => {
    const sessions = heardAs(sound);
    const accepted = shapes.filter((_, i) =>
      sessions[i].results.some((result) => result.acceptedAt > sound.at),
    );
    const played = shapes.filter((shape) => same(pitchesOf(SHAPES[shape]), sound.pitches));
    expect(accepted).toEqual(sound.good === false ? [] : played);
  });
});

// Judged leniently, as for playing along: a string that does not sound is
// let pass, a wrong note is not.
withRecordings.each(CHORDS)("$name, judged leniently", ({ file, sounds }) => {
  const shapes = Object.keys(SHAPES);
  const { options } = judgingFor("game");

  test.each(sounds)("the strum at $at s", { timeout: 60000 }, (sound) => {
    const next = sounds[sounds.indexOf(sound) + 1]?.at ?? Infinity;
    const sessions = replay(
      file,
      shapes.map((shape) => Array<Target>(4).fill({ pitches: pitchesOf(SHAPES[shape]) })),
      sound.at - 2,
      Math.min(sound.at + 0.9, next),
      options,
    );
    const accepted = shapes.filter((_, i) =>
      sessions[i].results.some((result) => result.acceptedAt > sound.at),
    );
    const played = shapes.filter((shape) => same(pitchesOf(SHAPES[shape]), sound.pitches));
    // A good strum is still told from every other shape.
    const expected = sound.good === false ? (sound.lenient ?? []) : played;
    expect(accepted.sort()).toEqual([...expected].sort());
  });
});

// Telling two chords apart, as counting chord changes does. Whichever other
// chord a strum is paired with, it is heard as the chord it is. A strum with
// a dead or a wrong string may go unheard, but is not taken for the other
// chord either.
withRecordings.each(CHORDS)("$name", ({ file, sounds }) => {
  const shapes = Object.keys(SHAPES);

  test("each strum is told from every other chord", { timeout: 120000 }, () => {
    const { sampleRate, samples } = load(file);
    const mistaken: string[] = [];
    sounds.forEach((sound, n) => {
      const played = shapes.find((shape) => same(pitchesOf(SHAPES[shape]), sound.pitches));
      if (played === undefined) {
        return;
      }
      const others = shapes.filter((shape) => shape !== played);
      const counters = others.map(
        (other) =>
          new ChangeCounter(
            [{ pitches: sound.pitches }],
            [{ pitches: pitchesOf(SHAPES[other]) }],
            DEFAULT_VERIFIER_OPTIONS,
          ),
      );
      const analyzer = new Analyzer(sampleRate);
      const hop = analyzer.hopSize;
      const first = Math.max(0, Math.round(((sound.at - 2) * sampleRate) / hop) * hop);
      const next = sounds[n + 1]?.at ?? Infinity;
      const last = Math.min(samples.length, Math.min(sound.at + 0.9, next) * sampleRate);
      for (let i = first; i + hop <= last; i += hop) {
        const frame = analyzer.push(samples.subarray(i, i + hop));
        const timed = later(frame, first / sampleRate);
        for (const counter of counters) {
          counter.push(timed);
        }
      }
      counters.forEach((counter, i) => {
        const heard = counter.events.filter((event) => event.strum > sound.at - 0.08);
        const right = heard.every((event) => event.chord === 0);
        if (!right || (sound.good !== false && heard.length === 0)) {
          const as = heard.length === 0 ? "nothing" : heard.map((event) => event.chord).join("");
          mistaken.push(`${played} at ${sound.at} s against ${others[i]}: heard as ${as}`);
        }
      });
    });
    expect(mistaken).toEqual([]);
  });
});
