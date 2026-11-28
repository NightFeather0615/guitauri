import { type Chord, chordVoicings, type Fingering, findChord, pitchesOf } from "./chords";

/** A built-in exercise, written in alphaTex. */
export interface Exercise {
  /** Names the exercise; what it is called is in the catalogues of the app. */
  id: string;
  tex: string;
}

// Notes are written fret.string, with string 1 the high E.
const EM = "(0.1 0.2 0.3 2.4 2.5 0.6)";
const G = "(3.1 0.2 0.3 0.4 2.5 3.6)";
const C = "(0.1 1.2 0.3 2.4 3.5)";
const D = "(2.1 3.2 2.3 0.4)";
const AM = "(0.1 1.2 2.3 2.4 0.5)";
const E = "(0.1 0.2 1.3 2.4 2.5 0.6)";
const A = "(0.1 2.2 2.3 2.4 0.5)";
const DM = "(1.1 3.2 2.3 0.4)";

export const EXERCISES: Exercise[] = [
  {
    id: "open-strings",
    tex: `\\tempo 60
:2 0.6 0.5 | 0.4 0.3 | 0.2 0.1 | 0.1 0.2 | 0.3 0.4 | 0.5 0.6`,
  },
  {
    id: "c-major-scale",
    tex: `\\tempo 60
:4 3.5 0.4 2.4 3.4 | 0.3 2.3 0.2 1.2 | 1.2 0.2 2.3 0.3 | 3.4 2.4 0.4 3.5`,
  },
  {
    id: "low-chromatic",
    tex: `\\tempo 60
:4 0.6 1.6 2.6 3.6 | 4.6 0.5 1.5 2.5 | 3.5 4.5 0.4 1.4`,
  },
  {
    id: "repeated-notes",
    tex: `\\tempo 60
:4 0.3 0.3 0.3 0.3 | 0.6 0.6 0.6 0.6 | 1.2 1.2 1.2 1.2`,
  },
  {
    id: "legato",
    tex: `\\tempo 60
:4 0.3 {h} 2.3 2.3 {h} 0.3 | 5.2 {h} 7.2 7.2 {h} 5.2 | 0.4 {h} 2.4 2.4 {h} 0.4`,
  },
  {
    id: "open-chords",
    tex: `\\tempo 60
:1 ${EM} | ${G} | ${C} | ${D} | ${AM} | ${E} | ${A} | ${DM}`,
  },
  {
    id: "chord-changes",
    tex: `\\tempo 60
:2 ${G} ${G} | ${C} ${C} | ${D} ${D} | ${G} ${EM} | ${AM} ${D} | ${G} ${G}`,
  },
  {
    id: "similar-chords",
    tex: `\\tempo 60
:2 ${E} ${EM} | ${E} ${EM} | ${A} ${AM} | ${A} ${AM} | ${D} ${DM} | ${D} ${DM}`,
  },
  {
    id: "e-minor-pentatonic",
    tex: `\\tempo 60
:4 0.6 3.6 0.5 2.5 | 0.4 2.4 0.3 2.3 | 0.2 3.2 0.1 3.1 | 3.1 0.1 3.2 0.2 | 2.3 0.3 2.4 0.4 | 2.5 0.5 3.6 0.6`,
  },
  {
    id: "a-minor-pentatonic",
    tex: `\\tempo 60
:4 5.6 8.6 5.5 7.5 | 5.4 7.4 5.3 7.3 | 5.2 8.2 5.1 8.1 | 8.1 5.1 8.2 5.2 | 7.3 5.3 7.4 5.4 | 7.5 5.5 8.6 5.6`,
  },
  {
    // Two notes on every string: the first plucked, the second hammered on
    // going up and pulled off coming down.
    id: "a-minor-pentatonic-legato",
    tex: `\\tempo 60
:4 5.6 {h} 8.6 5.5 {h} 7.5 | 5.4 {h} 7.4 5.3 {h} 7.3 | 5.2 {h} 8.2 5.1 {h} 8.1 | 8.1 {h} 5.1 8.2 {h} 5.2 | 7.3 {h} 5.3 7.4 {h} 5.4 | 7.5 {h} 5.5 8.6 {h} 5.6`,
  },
  {
    // Up from the C on the fifth string to the top, down to the open sixth
    // string, and back to where it began.
    id: "c-major-open",
    tex: `\\tempo 60
:4 3.5 0.4 2.4 3.4 | 0.3 2.3 0.2 1.2 | 3.2 0.1 1.1 3.1 | 1.1 0.1 3.2 1.2 | 0.2 2.3 0.3 3.4 | 2.4 0.4 3.5 2.5 | 0.5 3.6 1.6 0.6 | 1.6 3.6 0.5 2.5 | :1 3.5`,
  },
];

/** A chord to check, in one way of fingering it. */
export interface ChordCheck {
  chord: Chord;
  frets: Fingering;
  /** Whether that is the usual way to finger the chord. */
  usual: boolean;
}

const CHORD_CHECK = "chord-check:";

/**
 * A fingering as it is written in an id: a character for each string from
 * the sixth to the first, the fret or an x for a string that is not played.
 */
export function fingeringText(frets: Fingering): string {
  return frets.map((fret) => (fret === null ? "x" : String(fret))).join("");
}

function readFingering(written: string): Fingering | null {
  return /^[x0-9]{6}$/.test(written) ? [...written].map((one) => (one === "x" ? null : Number(one))) : null;
}

/**
 * Names the check of a chord as a piece: `chord-check:` and the name of the
 * chord, for the usual fingering, or with a colon and another fingering
 * after it, such as `chord-check:G:3x0003`.
 */
export function chordCheckId(chord: string, frets?: Fingering): string {
  return `${CHORD_CHECK}${chord}${frets === undefined ? "" : `:${fingeringText(frets)}`}`;
}

/**
 * The chord and fingering that a piece is the check of, if it is one.
 *
 * Any fingering of the chord can be asked for, not only those the table
 * lists: one that sounds notes of the chord and no others, on two strings
 * at least. So a check can leave a string out that a way of playing the
 * chord mutes.
 */
export function readChordCheck(id: string): ChordCheck | undefined {
  if (!id.startsWith(CHORD_CHECK)) {
    return undefined;
  }
  const [name, written, ...more] = id.slice(CHORD_CHECK.length).split(":");
  const chord = findChord(name);
  if (chord === undefined || more.length > 0) {
    return undefined;
  }
  if (written === undefined) {
    return { chord, frets: chord.frets, usual: true };
  }
  const frets = readFingering(written);
  if (frets === null) {
    return undefined;
  }
  const own = new Set(chordVoicings(chord).flatMap((pitches) => pitches.map((pitch) => pitch % 12)));
  const pitches = pitchesOf(frets);
  if (pitches.length < 2 || pitches.some((pitch) => !own.has(pitch % 12))) {
    return undefined;
  }
  return { chord, frets, usual: fingeringText(frets) === fingeringText(chord.frets) };
}

/** Times a chord is gone through when it is checked. */
const CHECK_ROUNDS = 4;

/**
 * The check of a chord, in alphaTex: its strings picked one by one from the
 * lowest, so that each is heard to ring, and then the chord strummed. That
 * several times over.
 */
export function chordCheckTex(frets: Fingering): string {
  const notes = frets.flatMap((fret, i) => (fret === null ? [] : [`${fret}.${6 - i}`]));
  const bars: string[] = [];
  for (let at = 0; at < notes.length; at += 4) {
    const picked = notes.slice(at, at + 4);
    // Rests fill the bar up.
    bars.push(`:4 ${[...picked, ...Array<string>(4 - picked.length).fill("r")].join(" ")}`);
  }
  bars.push(`:1 (${notes.join(" ")})`);
  return `\\tempo 60\n${Array<string>(CHECK_ROUNDS).fill(bars.join(" | ")).join(" | ")}`;
}
