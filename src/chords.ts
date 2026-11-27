/** A chord as it is fingered. */
export interface Chord {
  name: string;
  /** The fret on strings 6 to 1; null for a string that is not played. */
  frets: readonly (number | null)[];
}

/** MIDI notes of the open strings 6 to 1 in standard tuning. */
export const OPEN_STRINGS: readonly number[] = [40, 45, 50, 55, 59, 64];

const X = null;

/** Chords in open position, in the order beginners tend to meet them. */
export const CHORDS: readonly Chord[] = [
  { name: "A", frets: [X, 0, 2, 2, 2, 0] },
  { name: "D", frets: [X, X, 0, 2, 3, 2] },
  { name: "E", frets: [0, 2, 2, 1, 0, 0] },
  { name: "Am", frets: [X, 0, 2, 2, 1, 0] },
  { name: "Em", frets: [0, 2, 2, 0, 0, 0] },
  { name: "Dm", frets: [X, X, 0, 2, 3, 1] },
  { name: "G", frets: [3, 2, 0, 0, 0, 3] },
  { name: "C", frets: [X, 3, 2, 0, 1, 0] },
  { name: "A7", frets: [X, 0, 2, 0, 2, 0] },
  { name: "D7", frets: [X, X, 0, 2, 1, 2] },
  { name: "E7", frets: [0, 2, 0, 1, 0, 0] },
  { name: "G7", frets: [3, 2, 0, 0, 0, 1] },
  { name: "C7", frets: [X, 3, 2, 3, 1, 0] },
  { name: "B7", frets: [X, 2, 1, 2, 0, 2] },
  { name: "Fmaj7", frets: [X, X, 3, 2, 1, 0] },
  // The small shape; the bass notes of the full barre are let pass.
  { name: "F", frets: [X, X, 3, 2, 1, 1] },
];

export function findChord(name: string): Chord | undefined {
  return CHORDS.find((chord) => chord.name === name);
}

/** The MIDI notes of a chord, low to high. */
export function chordPitches(chord: Chord): number[] {
  return chord.frets.flatMap((fret, i) => (fret === null ? [] : [OPEN_STRINGS[i] + fret]));
}
