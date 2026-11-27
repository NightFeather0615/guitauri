export const PITCH_CLASS_NAMES = [
  "C",
  "C♯",
  "D",
  "D♯",
  "E",
  "F",
  "F♯",
  "G",
  "G♯",
  "A",
  "A♯",
  "B",
] as const;

/** Names a MIDI note number, for example 40 as "E2". */
export function midiToName(midi: number): string {
  const rounded = Math.round(midi);
  const name = PITCH_CLASS_NAMES[((rounded % 12) + 12) % 12];
  return `${name}${Math.floor(rounded / 12) - 1}`;
}

/** Deviation of a fractional MIDI note from the nearest semitone, in cents. */
export function centsOff(midi: number): number {
  return Math.round((midi - Math.round(midi)) * 100);
}
