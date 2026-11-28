/** The fret on strings 6 to 1; null for a string that is not played. */
export type Fingering = readonly (number | null)[];

/** The kinds of chords, in the order they are listed in. */
export const CHORD_GROUPS = ["open", "seventh", "suspended", "slash", "power", "barre"] as const;

export type ChordGroup = (typeof CHORD_GROUPS)[number];

/** A chord as it is fingered. */
export interface Chord {
  name: string;
  group: ChordGroup;
  /** The usual way to finger it, which is the one shown. */
  frets: Fingering;
  /**
   * Other ways to finger it that sound other notes, and count as well.
   *
   * Only those that need to be named: a fingering that doubles a note at the
   * octave, or leaves such a double out, is taken for the usual one anyway.
   */
  also?: readonly Fingering[];
}

/** MIDI notes of the open strings 6 to 1 in standard tuning. */
export const OPEN_STRINGS: readonly number[] = [40, 45, 50, 55, 59, 64];

const X = null;

/**
 * The chords the app knows, within each kind in the order beginners tend to
 * meet them.
 */
export const CHORDS: readonly Chord[] = [
  { name: "A", group: "open", frets: [X, 0, 2, 2, 2, 0] },
  { name: "D", group: "open", frets: [X, X, 0, 2, 3, 2] },
  { name: "E", group: "open", frets: [0, 2, 2, 1, 0, 0] },
  { name: "Am", group: "open", frets: [X, 0, 2, 2, 1, 0] },
  { name: "Em", group: "open", frets: [0, 2, 2, 0, 0, 0] },
  { name: "Dm", group: "open", frets: [X, X, 0, 2, 3, 1] },
  {
    name: "G",
    group: "open",
    frets: [3, 2, 0, 0, 0, 3],
    // Without the fifth string, and as a barre on the third fret.
    also: [
      [3, X, 0, 0, 0, 3],
      [3, 5, 5, 4, 3, 3],
    ],
  },
  {
    name: "C",
    group: "open",
    frets: [X, 3, 2, 0, 1, 0],
    // As a barre on the third fret.
    also: [[X, 3, 5, 5, 5, 3]],
  },
  // The small shape; the bass notes of the full barre are let pass.
  { name: "F", group: "open", frets: [X, X, 3, 2, 1, 1] },

  { name: "A7", group: "seventh", frets: [X, 0, 2, 0, 2, 0] },
  { name: "D7", group: "seventh", frets: [X, X, 0, 2, 1, 2] },
  { name: "E7", group: "seventh", frets: [0, 2, 0, 1, 0, 0] },
  { name: "G7", group: "seventh", frets: [3, 2, 0, 0, 0, 1] },
  { name: "C7", group: "seventh", frets: [X, 3, 2, 3, 1, 0] },
  { name: "B7", group: "seventh", frets: [X, 2, 1, 2, 0, 2] },
  { name: "Fmaj7", group: "seventh", frets: [X, X, 3, 2, 1, 0] },
  { name: "Em7", group: "seventh", frets: [0, 2, 2, 0, 3, 0] },

  { name: "Asus2", group: "suspended", frets: [X, 0, 2, 2, 0, 0] },
  { name: "Asus4", group: "suspended", frets: [X, 0, 2, 2, 3, 0] },
  { name: "Dsus2", group: "suspended", frets: [X, X, 0, 2, 3, 0] },
  { name: "Dsus4", group: "suspended", frets: [X, X, 0, 2, 3, 3] },
  { name: "Esus4", group: "suspended", frets: [0, 2, 2, 2, 0, 0] },
  { name: "A7sus4", group: "suspended", frets: [X, 0, 2, 0, 3, 0] },
  { name: "Cadd9", group: "suspended", frets: [X, 3, 2, 0, 3, 3] },

  { name: "D/F#", group: "slash", frets: [2, X, 0, 2, 3, 2] },
  { name: "G/B", group: "slash", frets: [X, 2, 0, 0, 0, 3] },
  { name: "C/G", group: "slash", frets: [3, 3, 2, 0, 1, 0] },
  { name: "Fmaj7/C", group: "slash", frets: [X, 3, 3, 2, 1, 0] },

  // Root, fifth and octave. One is told by its notes, wherever on the neck
  // it is played: A5 with the root on the sixth string sounds the same.
  { name: "E5", group: "power", frets: [0, 2, 2, X, X, X] },
  { name: "F5", group: "power", frets: [1, 3, 3, X, X, X] },
  { name: "F#5", group: "power", frets: [2, 4, 4, X, X, X] },
  { name: "G5", group: "power", frets: [3, 5, 5, X, X, X] },
  { name: "G#5", group: "power", frets: [4, 6, 6, X, X, X] },
  { name: "A5", group: "power", frets: [X, 0, 2, 2, X, X] },
  { name: "Bb5", group: "power", frets: [X, 1, 3, 3, X, X] },
  { name: "B5", group: "power", frets: [X, 2, 4, 4, X, X] },
  { name: "C5", group: "power", frets: [X, 3, 5, 5, X, X] },
  { name: "C#5", group: "power", frets: [X, 4, 6, 6, X, X] },
  { name: "D5", group: "power", frets: [X, X, 0, 2, 3, X] },
  { name: "Eb5", group: "power", frets: [X, 6, 8, 8, X, X] },

  { name: "F#m", group: "barre", frets: [2, 4, 4, 2, 2, 2] },
  { name: "Bm", group: "barre", frets: [X, 2, 4, 4, 3, 2] },
  { name: "Cm", group: "barre", frets: [X, 3, 5, 5, 4, 3] },
  { name: "C#m", group: "barre", frets: [X, 4, 6, 6, 5, 4] },
];

export function findChord(name: string): Chord | undefined {
  return CHORDS.find((chord) => chord.name === name);
}

/** The MIDI notes of a fingering, low to high. */
export function pitchesOf(frets: Fingering): number[] {
  return frets.flatMap((fret, i) => (fret === null ? [] : [OPEN_STRINGS[i] + fret]));
}

/** The MIDI notes of a chord as it is usually fingered, low to high. */
export function chordPitches(chord: Chord): number[] {
  return pitchesOf(chord.frets);
}

/** The notes of every way to finger a chord, the usual one first. */
export function chordVoicings(chord: Chord): number[][] {
  return [chord.frets, ...(chord.also ?? [])].map(pitchesOf);
}
