import { DEFAULT_VERIFIER_OPTIONS, type VerifierOptions } from "../dsp/verifier";
import { CLICK_SOUNDS } from "../metronome";
import type { Language } from "./i18n";

/** How forgiving the judging is. */
export type Strictness = "game" | "loose" | "standard" | "strict";

/** What the user has set up; kept between visits. */
export interface Settings {
  /** Input device, or an empty string for the system's default. */
  deviceId: string;
  /** Measured or typed latency in milliseconds, or null to estimate it. */
  latencyMs: number | null;
  strictness: Strictness;
  /** Thresholds set by hand, on top of the strictness. */
  overrides: Partial<VerifierOptions>;
  /** Minutes of practice aimed at per day. */
  dailyGoalMinutes: number;
  /** How loud what plays along is, 0 to 1. */
  backingVolume: number;
  /** The id of the sound the metronome has. */
  clickSound: string;
  /** Whether tempo mode shows the notes scrolling by, above the score. */
  lane: boolean;
  /** The language of the interface. */
  language: Language;
}

export const DEFAULT_SETTINGS: Settings = {
  deviceId: "",
  latencyMs: null,
  strictness: "standard",
  overrides: {},
  dailyGoalMinutes: 20,
  backingVolume: 0.7,
  clickSound: CLICK_SOUNDS[0].id,
  lane: true,
  language: "auto",
};

/** The thresholds that judging runs on. */
export interface Judging {
  options: VerifierOptions;
  /** How far from the beat a note may begin in tempo mode, in seconds. */
  tolerance: number;
}

const PRESETS: Record<Strictness, { options: Partial<VerifierOptions>; tolerance: number }> = {
  // For playing along: as loose, and a chord passes although some of its
  // strings do not sound. A wrong note in it is still a wrong note.
  game: {
    options: { toleranceCents: 60, chordMinEvidence: 0.06, chordMaxForeign: 0.12, lenientChords: true },
    tolerance: 0.2,
  },
  // Looser on pitch and on strings that hardly sound; still short of where a
  // wrong note in a chord would pass.
  loose: {
    options: { toleranceCents: 60, chordMinEvidence: 0.06, chordMaxForeign: 0.12 },
    tolerance: 0.2,
  },
  standard: { options: {}, tolerance: 0.15 },
  strict: {
    options: { toleranceCents: 35, chordMinEvidence: 0.1 },
    tolerance: 0.1,
  },
};

/** The thresholds for a strictness, with those set by hand on top. */
export function judgingFor(
  strictness: Strictness,
  overrides: Partial<VerifierOptions> = {},
): Judging {
  const preset = PRESETS[strictness];
  return {
    options: { ...DEFAULT_VERIFIER_OPTIONS, ...preset.options, ...overrides },
    tolerance: preset.tolerance,
  };
}

const KEY = "guitauri.settings";

export function loadSettings(): Settings {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...stored };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Without storage the settings last for this visit.
  }
}
