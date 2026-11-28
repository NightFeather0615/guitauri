import type { Fingering } from "./chords";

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
