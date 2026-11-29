/**
 * A recording that goes with a piece, to play along to: the player's own
 * audio, in one file or as stems, and where the score lies in it. The audio
 * itself is kept by `library.ts`; what is here is small and kept with the
 * settings of the browser.
 */
import type { Alignment } from "../dsp/align";
import { readZip } from "../zip";

/** Where the score lies in a recording, found or set by hand. */
export interface Placement extends Alignment {
  /** Whether the place of the first bar was set by hand. */
  byHand: boolean;
}

/** One file of the recording. */
export interface Stem {
  id: string;
  /** What it is called: its file name, without what all the files share. */
  name: string;
  /** Whether it is heard. */
  on: boolean;
}

/** The recording of a piece. */
export interface Recording {
  stems: Stem[];
  /** Null until the score was looked for in it. */
  placement: Placement | null;
}

/** What is kept of a recording besides its audio. */
interface Kept {
  placement: Placement | null;
  /** The ids of the stems that are switched off. */
  off: string[];
}

const KEY = "guitauri.recordings";

/** Below this, the place found for the score is a guess. */
export const SURE = 2.5;

/**
 * Seconds a stretch of the recording may lie from the beat before it is said
 * not to keep its tempo: a good part of what playing is allowed.
 */
export const STEADY = 0.04;

/** The endings of files that are taken for audio. */
export const AUDIO_ENDINGS = ["wav", "mp3", "flac", "ogg", "oga", "opus", "m4a", "aac", "webm"];

const ending = (name: string) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();

function readAll(): Record<string, Kept> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return typeof stored === "object" && stored !== null ? (stored as Record<string, Kept>) : {};
  } catch {
    return {};
  }
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** What is kept for a piece, with anything that is not as it should be left out. */
export function readKept(piece: string): Kept {
  const kept = readAll()[piece] as Partial<Kept> | undefined;
  const placed = kept?.placement as Partial<Placement> | null | undefined;
  const placement =
    placed != null && finite(placed.bpm) && placed.bpm > 0 && finite(placed.offset)
      ? {
          bpm: placed.bpm,
          offset: placed.offset,
          drift: finite(placed.drift) ? placed.drift : 0,
          standsOut: finite(placed.standsOut) ? placed.standsOut : 0,
          byHand: placed.byHand === true,
        }
      : null;
  const off = Array.isArray(kept?.off) ? kept.off.filter((id) => typeof id === "string") : [];
  return { placement, off };
}

/** Keeps what goes with the recording of a piece, or forgets it. */
export function writeKept(piece: string, recording: Recording | null): void {
  const all = readAll();
  if (recording === null) {
    delete all[piece];
  } else {
    all[piece] = {
      placement: recording.placement,
      off: recording.stems.filter((stem) => !stem.on).map((stem) => stem.id),
    };
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Without storage it lasts for this visit.
  }
}

/**
 * What files are called once what they all begin and end with is left out:
 * `song_drums.wav` and `song_guitar.wav` are "drums" and "guitar". A name
 * that would be empty is kept whole, as is the name of a single file.
 */
export function stemNames(names: readonly string[]): string[] {
  const bare = names.map((name) => name.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, ""));
  if (bare.length < 2) {
    return bare;
  }
  let head = 0;
  while (bare.every((name) => head < name.length && name[head] === bare[0][head])) {
    head++;
  }
  // Only at a break between words, so that "bass" and "brass" keep their b.
  while (head > 0 && /[\p{L}\p{N}]/u.test(bare[0][head - 1])) {
    head--;
  }
  let tail = 0;
  while (
    bare.every((name) => tail < name.length - head && name[name.length - 1 - tail] === bare[0][bare[0].length - 1 - tail])
  ) {
    tail++;
  }
  while (tail > 0 && /[\p{L}\p{N}]/u.test(bare[0][bare[0].length - tail])) {
    tail--;
  }
  return bare.map((name) => {
    const short = name.slice(head, name.length - tail).trim();
    return short === "" ? name : short;
  });
}

/** Audio that was handed in, not yet read. */
export interface Offered {
  /** The file name, with its ending. */
  name: string;
  data(): Promise<Blob>;
}

/**
 * The audio among files that were handed in: the files themselves, and
 * those inside any ZIP archive among them. What is not audio by its name is
 * left out.
 */
export async function audioAmong(files: readonly File[]): Promise<Offered[]> {
  const found: Offered[] = [];
  for (const file of files) {
    if (ending(file.name) === "zip") {
      for (const entry of await readZip(file)) {
        // Archives made on a Mac carry a shadow of every file.
        if (AUDIO_ENDINGS.includes(ending(entry.name)) && !entry.name.startsWith("__MACOSX/")) {
          found.push({ name: entry.name, data: async () => new Blob([await entry.bytes()]) });
        }
      }
    } else if (AUDIO_ENDINGS.includes(ending(file.name))) {
      found.push({ name: file.name, data: async () => file });
    }
  }
  return found;
}

/** What to play of a recording for a stretch of the score. */
export interface Segment {
  /** Seconds after the stretch begins at which the recording sets in. */
  delay: number;
  /** Seconds into the recording at which to begin. */
  from: number;
  /** Seconds to play; zero when the recording has nothing for the stretch. */
  length: number;
}

/**
 * Lays a stretch of the score into a recording. The stretch begins `quarters`
 * quarter notes after the first bar and lasts `seconds`; the recording is
 * `recorded` seconds long. Where the recording begins after the stretch
 * does, or ends before it, the rest is silence.
 */
export function segmentOf(placement: Placement, quarters: number, seconds: number, recorded: number): Segment {
  const begins = placement.offset + (quarters * 60) / placement.bpm;
  const delay = Math.max(0, -begins);
  const from = Math.max(0, begins);
  return { delay, from, length: Math.max(0, Math.min(seconds - delay, recorded - from)) };
}
