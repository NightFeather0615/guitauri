/** Counting chord changes, on synthesized strums. */
import { describe, expect, test } from "vitest";
import { type Chord, chordPitches, CHORDS, findChord, OPEN_STRINGS } from "../src/chords";
import { ChangeCounter, type ChangeOptions, compilePair, tellable } from "../src/dsp/changes";
import { midiToName } from "../src/dsp/notes";
import { DEFAULT_VERIFIER_OPTIONS } from "../src/dsp/verifier";
import { analyze, CONDITIONS } from "./helpers";
import { type Shape, strum, type SynthNote, synthesize } from "./synth";

const chord = (name: string): Chord => {
  const found = findChord(name);
  if (found === undefined) {
    throw new Error(`no chord ${name}`);
  }
  return found;
};

const shapeOf = (name: string): Shape =>
  chord(name).frets.map((fret, i) => (fret === null ? null : OPEN_STRINGS[i] + fret));

const target = (name: string) => ({ pitches: chordPitches(chord(name)) });

const noteOf = (frequency: number) => midiToName(Math.round(69 + 12 * Math.log2(frequency / 440)));

describe("what gives a chord away", () => {
  test("chords a finger apart differ in one note", () => {
    const pair = compilePair(target("E"), target("Em"));
    expect(pair.marks.map((marks) => marks.map(noteOf))).toEqual([["G♯3"], ["G3"]]);
  });

  test("a note that the other chord has as an overtone gives nothing away", () => {
    // The G on the first string is the octave of the open third string,
    // which G7 has as well. Only the F of G7 tells the two apart.
    const pair = compilePair(target("G"), target("G7"));
    expect(pair.marks.map((marks) => marks.map(noteOf))).toEqual([[], ["F4"]]);
  });

  test("any two of the built-in chords can be told apart", () => {
    for (const a of CHORDS) {
      for (const b of CHORDS) {
        if (a !== b) {
          expect(tellable(compilePair(target(a.name), target(b.name))), `${a.name} and ${b.name}`).toBe(true);
        }
      }
    }
  });
});

describe.each(CONDITIONS)("counting changes, $name", ({ noise, highPass }) => {
  /** Counts over strums of the named chords, `gap` seconds apart. */
  const count = (
    pair: [string, string],
    played: (string | SynthNote[])[],
    gap = 1,
    options: Partial<ChangeOptions> = {},
  ) => {
    const notes = played.flatMap((one, i) => {
      const start = 0.3 + i * gap;
      return typeof one === "string"
        ? strum(shapeOf(one), start)
        : one.map((note) => ({ ...note, start: note.start + start }));
    });
    const signal = synthesize(notes, { duration: 0.3 + played.length * gap + 0.5, noise, highPass });
    const counter = new ChangeCounter(target(pair[0]), target(pair[1]), DEFAULT_VERIFIER_OPTIONS, options);
    analyze(signal, (frame) => {
      counter.push(frame);
    });
    return counter;
  };

  test("chords strummed in turn are counted one by one", () => {
    const counter = count(["G", "C"], ["G", "C", "G", "C", "G", "C"]);
    expect(counter.count).toBe(6);
    expect(counter.events.map((event) => event.chord)).toEqual([0, 1, 0, 1, 0, 1]);
    expect(counter.strums).toBe(6);
  });

  test("either chord may come first", () => {
    expect(count(["G", "C"], ["C", "G", "C"]).count).toBe(3);
  });

  test("a chord strummed again is not a change", () => {
    const counter = count(["Am", "E"], ["Am", "Am", "E", "E", "E", "Am"]);
    expect(counter.count).toBe(3);
    expect(counter.events.map((event) => event.counted)).toEqual([true, false, true, false, false, true]);
  });

  test("chords a finger apart are kept apart", () => {
    expect(count(["A", "Am"], ["A", "Am", "A", "Am"]).count).toBe(4);
    expect(count(["D", "Dm"], ["D", "D", "D", "Dm"]).count).toBe(2);
  });

  test("a chord known only by the silence of the other's note is counted", () => {
    expect(count(["G", "G7"], ["G", "G7", "G", "G7"]).count).toBe(4);
  });

  test("two changes a second are followed", () => {
    expect(count(["Em", "D"], ["Em", "D", "Em", "D", "Em", "D", "Em", "D"], 0.5).count).toBe(8);
  });

  test("a knock on the guitar is not a chord", () => {
    const knock: SynthNote[] = [{ midi: 60, start: 0, amplitude: 0.3, noiseOnly: true }];
    const counter = count(["G", "C"], ["G", knock, "C", knock, knock, "G"]);
    expect(counter.count).toBe(3);
  });

  test("a chord with a dead string counts, unless every note is asked for", () => {
    // C major without its fifth string, the C that names it.
    const dead = strum(shapeOf("C").map((midi, i) => (i === 1 ? null : midi)), 0);
    const played = ["G", dead, "G", dead];
    expect(count(["G", "C"], played).count).toBe(4);
    const strict = count(["G", "C"], played, 1, { strict: true });
    expect(strict.count).toBe(1);
  });

  test("clean chords are counted when every note is asked for", () => {
    expect(count(["G", "C"], ["G", "C", "G", "C"], 1, { strict: true }).count).toBe(4);
    expect(count(["E", "Em"], ["E", "Em", "Em", "E"], 1, { strict: true }).count).toBe(3);
  });
});
