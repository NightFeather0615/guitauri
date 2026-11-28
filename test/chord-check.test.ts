/** The check of a chord: its strings picked one by one, then strummed. */
import * as alphaTab from "@coderline/alphatab";
import { describe, expect, test } from "vitest";
import { CHORDS, type Fingering, pitchesOf } from "../src/chords";
import { WaitModeSession } from "../src/dsp/session";
import { DEFAULT_VERIFIER_OPTIONS } from "../src/dsp/verifier";
import { chordCheckTex, readChordCheck } from "../src/exercises";
import { extractSteps, type Step } from "../src/score";
import { analyze, chordNamed, CONDITIONS, shapeOf } from "./helpers";
import { strum, type SynthNote, synthesize } from "./synth";

/** The fingering to check: of a chord as it is usually fingered, or of the check with an id. */
function fretsOf(name: string): Fingering {
  return readChordCheck(name)?.frets ?? chordNamed(name).frets;
}

function stepsOf(name: string): Step[] {
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(chordCheckTex(fretsOf(name)), new alphaTab.Settings());
  return extractSteps(importer.readScore(), 0);
}

/** Seconds between two picked strings, and before the strum. */
const GAP = 0.6;

describe("what a chord check asks for", () => {
  test.each(CHORDS.map((chord) => chord.name))("%s: every string from the lowest, then the chord, four times", (name) => {
    const pitches = pitchesOf(chordNamed(name).frets);
    const steps = stepsOf(name);
    const round = [...pitches.map((pitch) => [pitch]), pitches];
    expect(steps.map((step) => step.pitches)).toEqual([...round, ...round, ...round, ...round]);
    // A picked string is named with where it lies, so that it can be shown.
    const strings = chordNamed(name).frets.flatMap((fret, i) => (fret === null ? [] : [{ string: 6 - i, fret }]));
    expect(steps.slice(0, strings.length).map((step) => step.position)).toEqual(strings);
  });
});

describe.each(CONDITIONS)("a chord check, played, $name", ({ noise, highPass }) => {
  /**
   * How far a check gets when the strings are picked `GAP` apart while the
   * chord is held, so that every string rings on, and the chord is then
   * strummed. `spoil` changes what is picked.
   */
  const play = (name: string, spoil: (notes: SynthNote[]) => SynthNote[] = (notes) => notes) => {
    const shape = shapeOf(fretsOf(name));
    const picked: SynthNote[] = shape.flatMap((midi, i) => (midi === null ? [] : [{ midi, start: 0, string: 6 - i }]));
    picked.forEach((note, i) => {
      note.start = 0.2 + i * GAP;
    });
    const strummed = 0.2 + picked.length * GAP;
    const notes = [...spoil(picked), ...strum(shape, strummed)];
    const signal = synthesize(notes, { duration: strummed + 1.2, noise, highPass });
    const steps = stepsOf(name).slice(0, picked.length + 1);
    const session = new WaitModeSession(steps, DEFAULT_VERIFIER_OPTIONS);
    analyze(signal, (frame) => {
      session.push(frame);
    });
    return { session, steps, signal, starts: [...picked.map((note) => note.start), strummed] };
  };

  test.each(CHORDS.map((chord) => chord.name))("%s is followed string by string and as a whole", (name) => {
    const { session, steps, starts } = play(name);
    expect(session.results.length).toBe(steps.length);
    session.results.forEach((result, i) => {
      expect(result.acceptedAt - starts[i], `step ${i}`).toBeGreaterThan(0);
      expect(result.acceptedAt - starts[i], `step ${i}`).toBeLessThan(0.35);
    });
  });

  test("a check in another fingering asks for the strings of that fingering", () => {
    // G without its fifth string, and A without its first.
    for (const [id, strings] of [
      ["chord-check:G:3x0003", [6, 4, 3, 2, 1]],
      ["chord-check:A:x0222x", [5, 4, 3, 2]],
    ] as const) {
      const { session, steps } = play(id);
      expect(steps.slice(0, -1).map((step) => step.position?.string)).toEqual(strings);
      expect(session.results.length, id).toBe(steps.length);
    }
    // As it is usually fingered, G waits for the fifth string that was left out.
    const usual = stepsOf("G").slice(0, 7);
    const played = play("chord-check:G:3x0003");
    const session = new WaitModeSession(usual, DEFAULT_VERIFIER_OPTIONS);
    analyze(played.signal, (frame) => {
      session.push(frame);
    });
    expect(session.results.length).toBe(1);
  });

  test("a string that only thuds holds the check up", () => {
    // The third string of C major is muted: a knock, no note.
    const { session } = play("C", (notes) => notes.map((note, i) => (i === 2 ? { ...note, noiseOnly: true } : note)));
    expect(session.results.length).toBe(2);
  });

  test("a finger a fret off holds the check up", () => {
    // The second string of D major on its second fret, not its third.
    const { session } = play("D", (notes) => notes.map((note, i) => (i === 2 ? { ...note, midi: note.midi - 1 } : note)));
    expect(session.results.length).toBe(2);
  });
});
