/** Changes to and from the chords of the table, counted on synthesized strums. */
import { describe, expect, test } from "vitest";
import { type Fingering, OPEN_STRINGS } from "../src/chords";
import { ChangeCounter } from "../src/dsp/changes";
import { DEFAULT_VERIFIER_OPTIONS } from "../src/dsp/verifier";
import { analyze, chordNamed as chord, CONDITIONS, shapeOf, voicingsOf as voicings } from "./helpers";
import { strum, synthesize } from "./synth";

const X = null;

/**
 * Seconds between two strums: far enough apart for each to show an attack,
 * which counting strictly needs.
 */
const GAP = 1.2;

/**
 * Changes that are counted both ways: within each kind of chord, and from
 * the chords that were there before to the new ones next to them.
 */
const PAIRS: [string, string][] = [
  ["G", "Cadd9"],
  ["Cadd9", "Dsus4"],
  ["D", "Dsus2"],
  ["A", "Asus4"],
  ["E", "Esus4"],
  ["Em", "Em7"],
  ["A7sus4", "A7"],
  ["G", "D/F#"],
  ["C", "G/B"],
  ["Fmaj7/C", "C"],
  // The same chord over another bass note: only that note tells them apart.
  ["D", "D/F#"],
  ["C/G", "C"],
  ["G/B", "G"],
  ["E5", "A5"],
  ["G5", "C5"],
  ["F5", "Bb5"],
  ["D5", "D"],
  ["F#m", "Bm"],
  ["Bm", "D"],
  ["C#m", "A"],
  ["Cm", "G"],
];

describe.each(CONDITIONS)("changes between chords, $name", ({ noise, highPass }) => {
  /**
   * Counts over strums of the given fingerings, loosely and strictly. The
   * strings a chord leaves out are damped, as a hand changing chords does.
   */
  const count = (pair: [string, string], played: (string | Fingering)[]) => {
    const notes = played.flatMap((one, i) => {
      const start = 0.3 + i * GAP;
      const frets = typeof one === "string" ? chord(one).frets : one;
      const damped = frets.flatMap((fret, n) =>
        fret === null ? [{ midi: OPEN_STRINGS[n], start, string: 6 - n, amplitude: 0 }] : [],
      );
      return [...damped, ...strum(shapeOf(frets), start)];
    });
    const signal = synthesize(notes, { duration: 0.3 + played.length * GAP + 0.5, noise, highPass });
    const loose = new ChangeCounter(voicings(pair[0]), voicings(pair[1]), DEFAULT_VERIFIER_OPTIONS);
    const strict = new ChangeCounter(voicings(pair[0]), voicings(pair[1]), DEFAULT_VERIFIER_OPTIONS, {
      strict: true,
    });
    analyze(signal, (frame) => {
      loose.push(frame);
      strict.push(frame);
    });
    return { loose: loose.count, strict: strict.count };
  };

  test.each(PAIRS)("changes between %s and %s are counted, loosely and strictly", (a, b) => {
    expect(count([a, b], [a, b, a, b])).toEqual({ loose: 4, strict: 4 });
  });

  test("another fingering of a chord counts, also when every string is asked for", () => {
    const withoutFifth: Fingering = [3, X, 0, 0, 0, 3];
    const barre: Fingering = [3, 5, 5, 4, 3, 3];
    expect(count(["G", "C"], [withoutFifth, "C", barre, "C"])).toEqual({ loose: 4, strict: 4 });
    expect(count(["C", "Am"], [[X, 3, 5, 5, 5, 3], "Am", "C", "Am"])).toEqual({ loose: 4, strict: 4 });
  });
});
