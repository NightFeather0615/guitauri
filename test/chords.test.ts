/** The chords of the table, each strummed once on the synthesizer. */
import { describe, expect, test } from "vitest";
import { CHORD_GROUPS, CHORDS, chordVoicings, type Fingering, pitchesOf } from "../src/chords";
import { compilePair, tellable } from "../src/dsp/changes";
import { midiToName } from "../src/dsp/notes";
import { DEFAULT_VERIFIER_OPTIONS, StepVerifier } from "../src/dsp/verifier";
import { analyze, chordNamed as chord, CONDITIONS, shapeOf, voicingsOf as voicings } from "./helpers";
import { type Shape, strum, synthesize } from "./synth";

const X = null;

const noteOf = (frequency: number) => midiToName(Math.round(69 + 12 * Math.log2(frequency / 440)));

describe("the table of chords", () => {
  test("every chord has a name of its own, a kind and six strings", () => {
    const names = CHORDS.map((one) => one.name);
    expect(new Set(names).size).toBe(names.length);
    for (const one of CHORDS) {
      expect(CHORD_GROUPS).toContain(one.group);
      for (const frets of [one.frets, ...(one.also ?? [])]) {
        expect(frets.length, one.name).toBe(6);
        expect(pitchesOf(frets).length, one.name).toBeGreaterThan(1);
      }
      // A pair of chords is kept in the records as the two names with a plus.
      expect(one.name).not.toContain("+");
    }
  });

  test("the ways to finger a chord sound the same notes, whatever their octave", () => {
    const classes = (pitches: number[]) => [...new Set(pitches.map((pitch) => pitch % 12))].sort();
    for (const one of CHORDS) {
      const [usual, ...others] = chordVoicings(one);
      for (const other of others) {
        expect(classes(other), one.name).toEqual(classes(usual));
      }
    }
  });

  test("any two chords can be told apart, whichever way they are fingered", () => {
    for (const a of CHORDS) {
      for (const b of CHORDS) {
        if (a !== b) {
          expect(tellable(compilePair(voicings(a.name), voicings(b.name))), `${a.name} and ${b.name}`).toBe(true);
        }
      }
    }
  });

  test("a chord is given away only by notes that every way to finger it has", () => {
    // G has its B on the fifth string in one fingering and not in the other,
    // so the B says nothing. C as a barre has a G on the first string, so
    // that G does not give G major away either.
    const pair = compilePair(voicings("G"), voicings("C"));
    expect(pair.marks.map((marks) => marks.map(noteOf))).toEqual([
      ["G2", "D3", "B3"],
      ["C3", "C4", "E4"],
    ]);
  });
});

/**
 * Chords that, as they are usually fingered, pass for another one when
 * every string is asked for and nothing else is known.
 *
 * A lower string that sounds a note of the chord is let pass, so a chord
 * over another bass note is also the plain chord, and G with its low G is
 * also G over B. The low G of C over G has an overtone on the D that
 * C add 9 adds, which stands in for it. Where changes are counted between
 * two such chords, their marks decide.
 */
const ALSO_TAKEN_FOR: Record<string, string[]> = {
  G: ["G/B"],
  "D/F#": ["D"],
  "C/G": ["C", "Cadd9"],
  "Fmaj7/C": ["Fmaj7"],
};

/** The chords of the table that accept a strum of `shape`, note by note. */
function acceptedAs(shape: Shape, noise: number, highPass: number | undefined): string[] {
  const signal = synthesize(strum(shape, 0.1), { duration: 1.2, noise, highPass });
  const listening = CHORDS.flatMap((one) =>
    chordVoicings(one).map((pitches) => {
      const verifier = new StepVerifier(DEFAULT_VERIFIER_OPTIONS);
      verifier.setTarget({ pitches });
      return { name: one.name, verifier, accepted: false };
    }),
  );
  analyze(signal, (frame) => {
    for (const one of listening) {
      one.accepted = one.verifier.push(frame) || one.accepted;
    }
  });
  return [...new Set(listening.filter((one) => one.accepted).map((one) => one.name))];
}

describe.each(CONDITIONS)("every chord of the table, $name", ({ noise, highPass }) => {
  test.each(CHORDS.map((one) => one.name))("%s is accepted as itself and as no other", (name) => {
    const played = chord(name);
    const usual = acceptedAs(shapeOf(played.frets), noise, highPass);
    expect(usual.sort()).toEqual([name, ...(ALSO_TAKEN_FOR[name] ?? [])].sort());
    for (const frets of played.also ?? []) {
      expect(acceptedAs(shapeOf(frets), noise, highPass), frets.join(" ")).toEqual([name]);
    }
  });

  test("a fingering that only moves a note by an octave is the same chord", () => {
    const same: [string, Fingering][] = [
      // The first string open instead of on its third fret.
      ["Cadd9", [X, 3, 2, 0, 3, 0]],
      ["Em7", [0, 2, 2, 0, 3, 3]],
      ["A7sus4", [X, 0, 2, 0, 3, 3]],
      // G with the second string on its third fret.
      ["G", [3, 2, 0, 0, 3, 3]],
      // Barres: A and D on the fifth fret, F in full.
      ["A", [5, 7, 7, 6, 5, 5]],
      ["D", [X, 5, 7, 7, 7, 5]],
      ["F", [1, 3, 3, 2, 1, 1]],
    ];
    for (const [name, frets] of same) {
      expect(acceptedAs(shapeOf(frets), noise, highPass), `${name} as ${frets.join(" ")}`).toContain(name);
    }
  });

  test("a power chord is the same wherever it is played, with or without its octave", () => {
    // A5 from the sixth string, D5 from the fifth, E5 as two strings.
    expect(acceptedAs(shapeOf([5, 7, 7, X, X, X]), noise, highPass)).toEqual(["A5"]);
    expect(acceptedAs(shapeOf([X, 5, 7, 7, X, X]), noise, highPass)).toEqual(["D5"]);
    expect(acceptedAs(shapeOf([0, 2, X, X, X, X]), noise, highPass)).toEqual(["E5"]);
  });
});
