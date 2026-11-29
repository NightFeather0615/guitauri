/** One pass through a range of bars in tempo mode, as it is remembered. */
export interface PassRecord {
  /** Speed in percent of the score's tempo. */
  speed: number;
  bpm: number;
  steps: number;
  hits: number;
  /** Mean distance from the beat and mean signed error, in milliseconds. */
  meanError: number | null;
  bias: number | null;
  /** For each bar played: its number from one, its hits and its steps. */
  bars: [bar: number, hits: number, steps: number][];
  /** Signed errors of the hits in milliseconds, for the distribution. */
  errors: number[];
  /** The most steps hit in a row. Passes recorded before this was kept have none. */
  streak?: number;
  /**
   * How many of the notes were asked for, where it was not all of them: only
   * those on the beats, or on the half beats.
   */
  detail?: "beat" | "half";
}

/** What every record of practice holds, whatever was practised. */
interface RecordBase {
  /**
   * Identifies what was practised: an exercise id, the id of an imported
   * score, {@link changesSource} for a pair of chords, or the item of a
   * routine for practice that was only timed.
   */
  source: string;
  /** What it was called then. Built-in exercises are named by their id. */
  name: string;
  /** When it began, in milliseconds since the epoch. */
  startedAt: number;
  /** How long it lasted, in seconds. */
  seconds: number;
}

/** One session on a score, as it is remembered. */
export interface SessionRecord extends RecordBase {
  mode: "wait" | "tempo";
  /** Tempo mode: the passes that were played to the end. */
  passes: PassRecord[];
  /** Wait mode: steps in the range, steps played, steps that took retries. */
  steps: number;
  done: number;
  retried: number;
}

/** One run of counting changes between two chords, as it is remembered. */
export interface ChangesRecord extends RecordBase {
  mode: "changes";
  /** The names of the two chords, in the order they were chosen. */
  chords: [string, string];
  /** Changes counted. */
  count: number;
  /** How long the run was set to last, in seconds. */
  planned: number;
  /** Whether it ran to the end. Only then does the count say anything. */
  finished: boolean;
  /** Whether every note of a chord was asked for. */
  strict: boolean;
}

/**
 * Time spent on practice that the app did not judge, such as strumming
 * along with a song: all that is remembered is that it was done.
 */
export interface TimedRecord extends RecordBase {
  mode: "timed";
  /** How long it was set to last, in seconds. */
  planned: number;
  /** Whether the time was seen through to the end. */
  finished: boolean;
}

/** One run of strumming a pattern along with the metronome, as it is remembered. */
export interface StrumRecord extends RecordBase {
  mode: "strum";
  /** The pattern as it is written, and the beats of its bar. */
  pattern: string;
  beats: number;
  bpm: number;
  /** Strokes the run asked for, those that came on time, and strums too many. */
  strokes: number;
  hits: number;
  extras: number;
  /** Mean signed error of the strokes on time, in milliseconds; null without any. */
  bias: number | null;
  /** Whether it ran to the end. Only then does it say anything. */
  finished: boolean;
}

/** The guitar tuned string by string, as it is remembered. */
export interface TuningRecord extends RecordBase {
  mode: "tuning";
  /** How close to its pitch a string had to be, in cents. */
  cents: number;
  /** Strings that were found in tune, of six. */
  tuned: number;
  finished: boolean;
}

export type PracticeRecord = SessionRecord | ChangesRecord | TimedRecord | StrumRecord | TuningRecord;

const isSession = (record: PracticeRecord): record is SessionRecord =>
  record.mode === "wait" || record.mode === "tempo";

const isChanges = (record: PracticeRecord): record is ChangesRecord => record.mode === "changes";

/** Share of steps that must be hit for a pass to count as mastered. */
export const PASS_SHARE = 0.9;

/** The local calendar day of a time, as `YYYY-MM-DD`. */
export function dayOf(time: number): string {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Midnight at the beginning of the day `days` after the day of `time`. */
function dayStart(time: number, days = 0): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
}

/** Minutes practised on the day of `time`. */
export function minutesOn(records: readonly PracticeRecord[], time: number): number {
  const day = dayOf(time);
  const seconds = records
    .filter((record) => dayOf(record.startedAt) === day)
    .reduce((sum, record) => sum + record.seconds, 0);
  return seconds / 60;
}

/**
 * Days in a row with practice, counted back from today. A day without
 * practice so far does not break the row before it ends.
 */
export function streak(records: readonly PracticeRecord[], now: number): number {
  const days = new Set(records.map((record) => dayOf(record.startedAt)));
  let count = 0;
  let back = days.has(dayOf(now)) ? 0 : 1;
  while (days.has(dayOf(dayStart(now, -back)))) {
    count++;
    back++;
  }
  return count;
}

/** Minutes practised on each day of the week of `now`, Monday first. */
export function weekMinutes(records: readonly PracticeRecord[], now: number): number[] {
  const sinceMonday = (new Date(now).getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => minutesOn(records, dayStart(now, i - sinceMonday)));
}

const passed = (pass: PassRecord) => pass.steps > 0 && pass.hits / pass.steps >= PASS_SHARE;

/**
 * The highest speed at which a pass of the piece went well, or null. A pass
 * that left notes out does not count: it was not the piece yet.
 */
export function bestSpeed(records: readonly PracticeRecord[], source: string): number | null {
  const speeds = records
    .filter(isSession)
    .filter((record) => record.source === source)
    .flatMap((record) => record.passes.filter((pass) => passed(pass) && pass.detail === undefined).map((pass) => pass.speed));
  return speeds.length === 0 ? null : Math.max(...speeds);
}

/** The latest record of something that was practised, or null. */
export function lastRecord(
  records: readonly PracticeRecord[],
  source: string,
): PracticeRecord | null {
  const own = records.filter((record) => record.source === source);
  return own.length === 0 ? null : own.reduce((a, b) => (b.startedAt > a.startedAt ? b : a));
}

/** A bar that goes wrong often. */
export interface WeakBar {
  source: string;
  name: string;
  bar: number;
  hits: number;
  steps: number;
}

/** Notes a bar must have been played for before it is called weak. */
const WEAK_MIN_STEPS = 8;

/** Share of hits below which a bar is weak. */
const WEAK_SHARE = 0.8;

/**
 * The bars with the lowest share of hits over the fourteen days before
 * `now`, worst first.
 */
export function weakBars(records: readonly PracticeRecord[], now: number, limit = 3): WeakBar[] {
  const since = dayStart(now, -14);
  const bars = new Map<string, WeakBar>();
  for (const record of records.filter(isSession)) {
    if (record.startedAt < since) {
      continue;
    }
    for (const pass of record.passes) {
      for (const [bar, hits, steps] of pass.bars) {
        const key = `${record.source}\n${bar}`;
        const entry = bars.get(key) ?? { source: record.source, name: record.name, bar, hits: 0, steps: 0 };
        entry.hits += hits;
        entry.steps += steps;
        bars.set(key, entry);
      }
    }
  }
  return [...bars.values()]
    .filter((bar) => bar.steps >= WEAK_MIN_STEPS && bar.hits / bar.steps < WEAK_SHARE)
    .sort((a, b) => a.hits / a.steps - b.hits / b.steps)
    .slice(0, limit);
}

/**
 * Identifies a pair of chords in the records, whichever was chosen first.
 * Chord names hold no plus sign, so the two can be read back from it.
 */
export function changesSource(chords: readonly [string, string]): string {
  return `changes:${[...chords].sort().join("+")}`;
}

/** Changes a minute that a run came to. */
export function changesRate(record: ChangesRecord): number {
  return Math.round((record.count * 60) / record.planned);
}

/** The runs with a pair of chords that went to the end, oldest first. */
export function changesRuns(records: readonly PracticeRecord[], source: string): ChangesRecord[] {
  return records
    .filter(isChanges)
    .filter((record) => record.source === source && record.finished)
    .sort((a, b) => a.startedAt - b.startedAt);
}

/** The most changes a minute that a pair of chords was played at, or null. */
export function bestChanges(records: readonly PracticeRecord[], source: string): number | null {
  const rates = changesRuns(records, source).map(changesRate);
  return rates.length === 0 ? null : Math.max(...rates);
}

/** The pairs of chords that were counted, most lately practised first. */
export function changesPairs(records: readonly PracticeRecord[]): ChangesRecord[] {
  const latest = new Map<string, ChangesRecord>();
  for (const record of records.filter(isChanges)) {
    const known = latest.get(record.source);
    if (known === undefined || record.startedAt > known.startedAt) {
      latest.set(record.source, record);
    }
  }
  return [...latest.values()].sort((a, b) => b.startedAt - a.startedAt);
}

const isStrum = (record: PracticeRecord): record is StrumRecord => record.mode === "strum";

/** Identifies a strumming pattern in the records, whatever tempo it was played at. */
export function strumSource(pattern: string, beats: number): string {
  return `strum:${beats}:${pattern}`;
}

/** What the tuning of the guitar is known by in the records. */
export const TUNING_SOURCE = "tuning";

/** Most strums too many, as a share of the strokes, for a run to have gone well. */
const EXTRA_SHARE = 0.1;

/**
 * Whether a run of a pattern went well: it ran to the end, nine strokes in
 * ten came on time, and no more than one strum in ten was one too many.
 */
export function strumWentWell(record: StrumRecord): boolean {
  return (
    record.finished &&
    record.strokes > 0 &&
    record.hits / record.strokes >= PASS_SHARE &&
    record.extras <= record.strokes * EXTRA_SHARE
  );
}

/** The runs of a pattern that went to the end, oldest first. */
export function strumRuns(records: readonly PracticeRecord[], source: string): StrumRecord[] {
  return records
    .filter(isStrum)
    .filter((record) => record.source === source && record.finished)
    .sort((a, b) => a.startedAt - b.startedAt);
}

/** The fastest a pattern was strummed at in a run that went well, in beats a minute, or null. */
export function bestStrum(records: readonly PracticeRecord[], source: string): number | null {
  const tempos = strumRuns(records, source)
    .filter(strumWentWell)
    .map((record) => record.bpm);
  return tempos.length === 0 ? null : Math.max(...tempos);
}

/** The tempo a pattern was strummed at last, whether or not that run went to the end, or null. */
export function lastStrumTempo(records: readonly PracticeRecord[], source: string): number | null {
  return strumPatterns(records).find((record) => record.source === source)?.bpm ?? null;
}

/** The patterns that were strummed, most lately practised first. */
export function strumPatterns(records: readonly PracticeRecord[]): StrumRecord[] {
  const latest = new Map<string, StrumRecord>();
  for (const record of records.filter(isStrum)) {
    const known = latest.get(record.source);
    if (known === undefined || record.startedAt > known.startedAt) {
      latest.set(record.source, record);
    }
  }
  return [...latest.values()].sort((a, b) => b.startedAt - a.startedAt);
}

const KEY = "guitauri.history";

/** Records that are kept; older ones are dropped. */
const MAX_RECORDS = 1000;

export function loadHistory(): PracticeRecord[] {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(stored) ? (stored as PracticeRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveHistory(records: readonly PracticeRecord[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(records.slice(-MAX_RECORDS)));
  } catch {
    // Without storage the history lasts for this visit.
  }
}
