import { describe, expect, test } from "vitest";
import { WaitModeSession } from "../src/dsp/session";
import {
  DEFAULT_VERIFIER_OPTIONS,
  StepVerifier,
  type Target,
} from "../src/dsp/verifier";
import { judgingFor } from "../src/app/settings";
import { analyze, CONDITIONS } from "./helpers";
import { pitchesOf, SHAPES, strum, synthesize, type SynthNote } from "./synth";

const target = (name: string): Target => ({ pitches: pitchesOf(SHAPES[name]) });

/** Whether a verifier waiting for `target` ever accepts `signal`. */
function accepts(signal: Float32Array, target: Target, options = DEFAULT_VERIFIER_OPTIONS): boolean {
  const verifier = new StepVerifier(options);
  verifier.setTarget(target);
  let accepted = false;
  analyze(signal, (frame) => {
    accepted = verifier.push(frame) || accepted;
  });
  return accepted;
}

/**
 * Those of the named shapes that a verifier waiting for them ever accepts
 * `signal` as. The signal is analyzed once for all of them.
 */
function acceptedAmong(
  signal: Float32Array,
  names: string[],
  options = DEFAULT_VERIFIER_OPTIONS,
): string[] {
  const listening = names.map((name) => {
    const verifier = new StepVerifier(options);
    verifier.setTarget(target(name));
    return { name, verifier, accepted: false };
  });
  analyze(signal, (frame) => {
    for (const one of listening) {
      one.accepted = one.verifier.push(frame) || one.accepted;
    }
  });
  return listening.filter((one) => one.accepted).map((one) => one.name);
}

function run(signal: Float32Array, targets: Target[]): WaitModeSession {
  const session = new WaitModeSession(targets, DEFAULT_VERIFIER_OPTIONS);
  analyze(signal, (frame) => {
    session.push(frame);
  });
  return session;
}

describe.each(CONDITIONS)("chords, $name", ({ noise, highPass }) => {
  const names = Object.keys(SHAPES);
  test.each(names)("played %s is accepted only as itself", (played) => {
    const signal = synthesize(strum(SHAPES[played], 0.1), { duration: 1.2, noise, highPass });
    expect(acceptedAmong(signal, names)).toEqual([played]);
  });

  test("a chord change is followed", () => {
    const signal = synthesize(
      [...strum(SHAPES.G, 0.1), ...strum(SHAPES.C, 1.0), ...strum(SHAPES.D, 1.9)],
      { duration: 2.8, noise, highPass },
    );
    const session = run(signal, [target("G"), target("C"), target("D")]);
    expect(session.done).toBe(true);
    const expectedStarts = [0.1, 1.0, 1.9];
    session.results.forEach((result, i) => {
      expect(result.acceptedAt - expectedStarts[i]).toBeGreaterThan(0);
      expect(result.acceptedAt - expectedStarts[i]).toBeLessThan(0.3);
    });
  });

  test("a chord with one wrong finger is rejected", () => {
    // C major with the third string fretted at 1 (G sharp) instead of open.
    const wrong = [null, 48, 52, 56, 60, 64];
    const signal = synthesize(strum(wrong, 0.1), { duration: 1.2, noise, highPass });
    expect(accepts(signal, target("C"))).toBe(false);
  });

  test("a chord with a muted string is rejected", () => {
    // G major without the open fourth string, its only D.
    const muted = [43, 47, null, 55, 59, 67];
    const signal = synthesize(strum(muted, 0.1), { duration: 1.2, noise, highPass });
    expect(accepts(signal, target("G"))).toBe(false);
  });

  // A microphone that rolls off the bass hides most of a stray low string,
  // so this is only expected to be caught on a full-range signal.
  test.skipIf(highPass !== undefined)("a chord with an extra open string is rejected", () => {
    // D major with the open sixth string hit by accident.
    const extra = [40, null, 50, 57, 62, 66];
    const signal = synthesize(strum(extra, 0.1), { duration: 1.2, noise, highPass });
    expect(accepts(signal, target("D"))).toBe(false);
  });

  test("a wrong note in place of an octave double is rejected", () => {
    // G major with the first string left open: an E where the G belongs,
    // whose pitch the third string has an octave lower.
    const open = [43, 47, 50, 55, 59, 64];
    const signal = synthesize(strum(open, 0.1), { duration: 1.2, noise, highPass });
    expect(accepts(signal, target("G"))).toBe(false);
    // C major with the second string left open: a B where the C belongs.
    const flat = [null, 48, 52, 55, 59, 64];
    const other = synthesize(strum(flat, 0.1), { duration: 1.2, noise, highPass });
    expect(accepts(other, target("C"))).toBe(false);
  });

  test("an extra bass string that belongs to the chord is let pass", () => {
    // D major and D minor with the open fifth string, an A.
    for (const name of ["D", "Dm"]) {
      const shape = [null, 45, ...SHAPES[name].slice(2)];
      const signal = synthesize(strum(shape, 0.1), { duration: 1.2, noise, highPass });
      expect(acceptedAmong(signal, names)).toEqual([name]);
    }
  });

  test("a ringing chord does not satisfy the next identical step", () => {
    const signal = synthesize(strum(SHAPES.Em, 0.1), { duration: 2.5, noise, highPass });
    expect(run(signal, [target("Em"), target("Em")]).results.length).toBe(1);
  });

  test("the same chord strummed twice satisfies two steps", () => {
    const signal = synthesize([...strum(SHAPES.Em, 0.1), ...strum(SHAPES.Em, 0.9)], {
      duration: 1.8,
      noise,
      highPass,
    });
    expect(run(signal, [target("Em"), target("Em")]).done).toBe(true);
  });
});

// As for playing along: strings that do not sound are let off, wrong notes
// are not.
describe.each(CONDITIONS)("chords judged leniently, $name", ({ noise, highPass }) => {
  const names = Object.keys(SHAPES);
  const { options } = judgingFor("game");
  const strummed = (shape: readonly (number | null)[]) =>
    synthesize(strum(shape, 0.1), { duration: 1.2, noise, highPass });

  test.each(names)("played %s is accepted only as itself", (played) => {
    expect(acceptedAmong(strummed(SHAPES[played]), names, options)).toEqual([played]);
  });

  test("a chord passes without one of its strings", () => {
    // G major without the open fourth string, its only D.
    const muted = strummed([43, 47, null, 55, 59, 67]);
    expect(accepts(muted, target("G"))).toBe(false);
    expect(acceptedAmong(muted, names, options)).toEqual(["G"]);
    // C major from the fourth string up, without its lowest note.
    expect(acceptedAmong(strummed([null, null, 52, 55, 60, 64]), names, options)).toEqual(["C"]);
  });

  test("without its third, a chord is as much major as minor", () => {
    // The D shapes without the first string.
    const bare = strummed([null, null, 50, 57, 62, null]);
    expect(acceptedAmong(bare, names, options)).toEqual(["D", "Dm"]);
  });

  test("a string a fret off is still a mistake", () => {
    // C major with the third string fretted at 1, a G sharp for the G.
    expect(accepts(strummed([null, 48, 52, 56, 60, 64]), target("C"), options)).toBe(false);
    // C major with the second string left open, a B for the C.
    expect(accepts(strummed([null, 48, 52, 55, 59, 64]), target("C"), options)).toBe(false);
    // A minor with the fourth string a fret too high, an F for the E.
    expect(accepts(strummed([null, 45, 53, 57, 60, 64]), target("Am"), options)).toBe(false);
  });

  test("a wrong note far from the right one is still a mistake", () => {
    // G major with the first string left open, an E for the G.
    expect(accepts(strummed([43, 47, 50, 55, 59, 64]), target("G"), options)).toBe(false);
  });

  test("the lowest string alone is not the chord", () => {
    for (const name of ["Em", "G", "E"]) {
      const lone = synthesize([{ midi: pitchesOf(SHAPES[name])[0], start: 0.1, amplitude: 0.3 }], {
        duration: 1.2,
        noise,
        highPass,
      });
      expect(accepts(lone, target(name), options)).toBe(false);
    }
  });

  test("the two lowest strings alone are not the chord", () => {
    // Half of the other notes are asked for: of G major, the B or the D.
    expect(accepts(strummed([43, null, null, 55, null, 67]), target("G"), options)).toBe(false);
  });
});

describe.each(CONDITIONS)("wait mode, $name", ({ noise, highPass }) => {
  test("a scale is accepted note by note", () => {
    const scale = [48, 50, 52, 53, 55, 57, 59, 60];
    const notes: SynthNote[] = scale.map((midi, i) => ({ midi, start: 0.2 + i * 0.4 }));
    const signal = synthesize(notes, { duration: 3.8, noise, highPass });
    const session = run(
      signal,
      scale.map((midi) => ({ pitches: [midi] })),
    );
    expect(session.done).toBe(true);
    session.results.forEach((result, i) => {
      const delay = result.acceptedAt - notes[i].start;
      expect(delay).toBeGreaterThan(0);
      expect(delay).toBeLessThan(0.12);
      expect(result.onsets).toBe(1);
    });
  });

  test("a ringing note does not satisfy the next identical step", () => {
    const signal = synthesize([{ midi: 45, start: 0.2 }], { duration: 2, noise, highPass });
    const session = run(signal, [{ pitches: [45] }, { pitches: [45] }]);
    expect(session.results.length).toBe(1);
  });

  test("plucking another string does not repeat a ringing note", () => {
    // A2 rings on; D3 is plucked where a second A2 is expected.
    const signal = synthesize(
      [
        { midi: 45, start: 0.2, string: 5 },
        { midi: 50, start: 0.8, string: 4 },
      ],
      { duration: 1.8, noise, highPass },
    );
    const session = run(signal, [{ pitches: [45] }, { pitches: [45] }]);
    expect(session.results.length).toBe(1);
  });

  test("the same note plucked twice satisfies two steps", () => {
    const signal = synthesize(
      [
        { midi: 45, start: 0.2 },
        { midi: 45, start: 0.8 },
      ],
      { duration: 1.6, noise, highPass },
    );
    const session = run(signal, [{ pitches: [45] }, { pitches: [45] }]);
    expect(session.done).toBe(true);
  });

  test("wrong notes are not accepted", () => {
    // Expecting E2; the player hits F2, then E3, then finally E2.
    const signal = synthesize(
      [
        { midi: 41, start: 0.2 },
        { midi: 52, start: 0.9 },
        { midi: 40, start: 1.6 },
      ],
      { duration: 2.4, noise, highPass },
    );
    const session = run(signal, [{ pitches: [40] }]);
    expect(session.done).toBe(true);
    expect(session.results[0].acceptedAt).toBeGreaterThan(1.6);
    expect(session.results[0].onsets).toBe(3);
  });

  test("silence and noise accept nothing", () => {
    const signal = synthesize([], { duration: 2, noise, highPass });
    expect(run(signal, [{ pitches: [40] }]).results.length).toBe(0);
    expect(run(signal, [target("G")]).results.length).toBe(0);
  });
});

describe.each(CONDITIONS)("single notes over ringing strings, $name", ({ noise, highPass }) => {
  // The open sixth string is plucked first and keeps ringing throughout.
  const over = (played: number, expected: number) => {
    const signal = synthesize(
      [
        { midi: 40, start: 0.2, string: 6 },
        { midi: played, start: 0.8, string: 3 },
      ],
      { duration: 1.8, noise, highPass },
    );
    return run(signal, [{ pitches: [40] }, { pitches: [expected] }]);
  };

  test("the next note on another string is accepted", () => {
    const session = over(57, 57);
    expect(session.done).toBe(true);
    expect(session.results[1].acceptedAt - 0.8).toBeLessThan(0.3);
  });

  test("an arpeggio is accepted note by note", () => {
    // E minor, let ring: every string keeps sounding.
    const pitches = [40, 47, 52, 55, 59, 64];
    const notes: SynthNote[] = pitches.map((midi, i) => ({ midi, start: 0.2 + i * 0.4, string: 6 - i }));
    const signal = synthesize(notes, { duration: 3, noise, highPass });
    const session = run(signal, pitches.map((midi) => ({ pitches: [midi] })));
    expect(session.done).toBe(true);
    session.results.forEach((result, i) => {
      expect(result.acceptedAt - notes[i].start).toBeGreaterThan(0);
      expect(result.acceptedAt - notes[i].start).toBeLessThan(0.3);
    });
  });

  test("a wrong note is rejected", () => {
    expect(over(55, 57).results.length).toBe(1);
  });

  test("a wrong note is rejected when the ringing string has an overtone on the target", () => {
    // E3 is expected; the ringing E2 already has energy there.
    expect(over(55, 52).results.length).toBe(1);
    expect(over(52, 52).done).toBe(true);
  });

  test("the octave below the target is rejected", () => {
    // E4 is expected, E3 is played: its second partial sits on E4.
    expect(over(52, 64).results.length).toBe(1);
    expect(over(64, 64).done).toBe(true);
  });
});

describe.each(CONDITIONS)("notes that are already ringing, $name", ({ noise, highPass }) => {
  test("a string left ringing is not taken for the next step", () => {
    // B3 is plucked and rings on. E4 follows and is then damped (a silent
    // note on its string), which leaves the B3 as the only sound. Nobody
    // plays the third step.
    const signal = synthesize(
      [
        { midi: 59, start: 0.2, string: 2 },
        { midi: 64, start: 0.8, string: 1 },
        { midi: 64, start: 1.4, string: 1, amplitude: 0 },
      ],
      { duration: 3, noise, highPass },
    );
    const session = run(signal, [{ pitches: [59] }, { pitches: [64] }, { pitches: [59] }]);
    expect(session.results.length).toBe(2);
  });

  test("a knock does not repeat a ringing note", () => {
    const signal = synthesize(
      [
        { midi: 45, start: 0.2, string: 5 },
        { midi: 45, start: 0.8, amplitude: 0.3, noiseOnly: true },
      ],
      { duration: 1.8, noise, highPass },
    );
    const session = run(signal, [{ pitches: [45] }, { pitches: [45] }]);
    expect(session.results.length).toBe(1);
  });

  test("a hammer-on is accepted without an attack", () => {
    // G3 plucked, then A3 hammered on the same string.
    const signal = synthesize(
      [
        { midi: 55, start: 0.2, string: 3 },
        { midi: 57, start: 0.8, string: 3, legato: true, amplitude: 0.12 },
      ],
      { duration: 1.6, noise, highPass },
    );
    const hammered = run(signal, [{ pitches: [55] }, { pitches: [57], legato: true }]);
    expect(hammered.done).toBe(true);
    expect(hammered.results[1].acceptedAt).toBeGreaterThan(0.8);
    expect(hammered.results[1].acceptedAt).toBeLessThan(1.1);
    expect(hammered.results[1].via).toBe("legato");

    // Where the score has a plucked note, the same sound is the fretting
    // finger landing early, not the note being played.
    const plucked = run(signal, [{ pitches: [55] }, { pitches: [57] }]);
    expect(plucked.results.length).toBe(1);
  });
});

describe.each([44100, 96000, 192000])("at %i Hz", (sampleRate) => {
  test("notes and chords are judged as at 48 kHz", { timeout: 30000 }, () => {
    const notes: SynthNote[] = [
      { midi: 40, start: 0.2, string: 6 },
      { midi: 57, start: 0.7, string: 3 },
      ...strum(SHAPES.G, 1.2),
      ...strum(SHAPES.Em, 2.1),
    ];
    const signal = synthesize(notes, { sampleRate, duration: 3, noise: 0.001 });
    const targets = [{ pitches: [40] }, { pitches: [57] }, target("G"), target("Em")];
    const session = new WaitModeSession(targets, DEFAULT_VERIFIER_OPTIONS);
    analyze(signal, (frame) => session.push(frame), sampleRate);
    expect(session.done).toBe(true);
    const starts = [0.2, 0.7, 1.2, 2.1];
    session.results.forEach((result, i) => {
      expect(result.acceptedAt - starts[i]).toBeGreaterThan(0);
      expect(result.acceptedAt - starts[i]).toBeLessThan(0.3);
    });

    // The wrong chord is still rejected.
    const wrong = new WaitModeSession([target("E")], DEFAULT_VERIFIER_OPTIONS);
    analyze(
      synthesize(strum(SHAPES.Em, 0.1), { sampleRate, duration: 1.2, noise: 0.001 }),
      (frame) => wrong.push(frame),
      sampleRate,
    );
    expect(wrong.results.length).toBe(0);
  });
});
