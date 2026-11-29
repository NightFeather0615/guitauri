import type { model } from "@coderline/alphatab";
import { midiToName } from "./dsp/notes";
import type { WrittenNote } from "./dsp/align";
import type { Target } from "./dsp/verifier";

/** Ticks per quarter note in alphaTab's timing. */
export const TICKS_PER_QUARTER = 960;

/** One beat of the score that the player has to play. */
export interface Step extends Target {
  beat: model.Beat;
  /** The names of the notes to play, low to high. */
  label: string;
  /**
   * For a single note, where it is played. Strings count from the highest,
   * as players count them.
   */
  position: { string: number; fret: number } | null;
  legato: boolean;
  /**
   * Every note of it with where the score has it played. The string counts
   * from the highest and is 0 where the score names none, as one in plain
   * notation does not.
   */
  notes: { pitch: number; string: number; fret: number }[];
  /** When it begins, in ticks from the beginning of the score, and how long it lasts. */
  tick: number;
  ticks: number;
  /** Index of the bar it is in. */
  bar: number;
}

/** The timing of one bar. */
export interface BarInfo {
  /** When it begins, in ticks from the beginning of the score. */
  tick: number;
  /** Its length in ticks; shorter than the metre says for a pick-up bar. */
  ticks: number;
  /** Beats per bar and the length of one, as the time signature has them. */
  beats: number;
  beatTicks: number;
}

/** Lists the timing of every bar of a score. Repeats are not unrolled. */
export function barsOf(score: model.Score): BarInfo[] {
  return score.masterBars.map((bar) => ({
    tick: bar.start,
    ticks: bar.calculateDuration(),
    beats: bar.timeSignatureNumerator,
    beatTicks: (TICKS_PER_QUARTER * 4) / bar.timeSignatureDenominator,
  }));
}

/**
 * Lists the beats of a track that contain notes to play, in score order.
 *
 * Rests, tied notes and dead notes produce no sound of their own and are
 * left out. Repeats are not unrolled: every bar appears once.
 */
export function extractSteps(score: model.Score, trackIndex: number): Step[] {
  const steps: Step[] = [];
  const staff = score.tracks[trackIndex]?.staves.find((s) => !s.isPercussion);
  if (staff === undefined) {
    return steps;
  }
  const strings = staff.tuning.length;
  for (const bar of staff.bars) {
    for (const beat of bar.voices[0]?.beats ?? []) {
      if (beat.isRest || beat.isEmpty) {
        continue;
      }
      const notes = beat.notes
        .filter((note) => !note.isTieDestination && !note.isDead)
        .sort((a, b) => a.realValue - b.realValue);
      if (notes.length === 0) {
        continue;
      }
      const label = notes.map((note) => midiToName(note.realValue)).join(" ");
      // The model counts strings from the lowest.
      const position =
        notes.length === 1 && strings > 0
          ? { string: strings - notes[0].string + 1, fret: notes[0].fret }
          : null;
      // Begun by the fretting hand alone: no pluck to listen for.
      const legato = notes.every(
        (note) => note.isHammerPullDestination || note.slideOrigin !== null,
      );
      steps.push({
        beat,
        pitches: notes.map((note) => note.realValue),
        label,
        position,
        legato,
        notes: notes.map((note) => ({
          pitch: note.realValue,
          string: strings > 0 ? strings - note.string + 1 : 0,
          fret: strings > 0 ? note.fret : -1,
        })),
        tick: beat.absolutePlaybackStart,
        ticks: beat.playbackDuration,
        bar: bar.index,
      });
    }
  }
  return steps;
}

/**
 * Lists every note of a track with when it sounds, in quarter notes from
 * the first bar, to lay a recording against. Like the steps, it has every
 * bar once. Dead notes are left out; a tied note is there, as it sounds on,
 * but not struck.
 */
export function writtenNotes(score: model.Score, trackIndex: number): WrittenNote[] {
  const notes: WrittenNote[] = [];
  for (const staff of score.tracks[trackIndex]?.staves ?? []) {
    if (staff.isPercussion) {
      continue;
    }
    for (const bar of staff.bars) {
      for (const voice of bar.voices) {
        for (const beat of voice.beats) {
          for (const note of beat.notes) {
            if (!note.isDead) {
              notes.push({
                start: beat.absolutePlaybackStart / TICKS_PER_QUARTER,
                length: beat.playbackDuration / TICKS_PER_QUARTER,
                pitch: note.realValue,
                struck: !note.isTieDestination,
              });
            }
          }
        }
      }
    }
  }
  return notes;
}
