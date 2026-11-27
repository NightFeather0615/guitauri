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
}

/** One practice session, as it is remembered. */
export interface SessionRecord {
  /** Identifies the piece: an exercise id, or the id of an imported score. */
  source: string;
  name: string;
  mode: "wait" | "tempo";
  /** When it began, in milliseconds since the epoch. */
  startedAt: number;
  /** How long it lasted, in seconds. */
  seconds: number;
  /** Tempo mode: the passes that were played to the end. */
  passes: PassRecord[];
  /** Wait mode: steps in the range, steps played, steps that took retries. */
  steps: number;
  done: number;
  retried: number;
}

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
export function minutesOn(records: readonly SessionRecord[], time: number): number {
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
export function streak(records: readonly SessionRecord[], now: number): number {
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
export function weekMinutes(records: readonly SessionRecord[], now: number): number[] {
  const sinceMonday = (new Date(now).getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => minutesOn(records, dayStart(now, i - sinceMonday)));
}

const passed = (pass: PassRecord) => pass.steps > 0 && pass.hits / pass.steps >= PASS_SHARE;

/** The highest speed at which a pass of the piece went well, or null. */
export function bestSpeed(records: readonly SessionRecord[], source: string): number | null {
  const speeds = records
    .filter((record) => record.source === source)
    .flatMap((record) => record.passes.filter(passed).map((pass) => pass.speed));
  return speeds.length === 0 ? null : Math.max(...speeds);
}

/** The latest session of a piece, or null. */
export function lastSession(
  records: readonly SessionRecord[],
  source: string,
): SessionRecord | null {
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
export function weakBars(records: readonly SessionRecord[], now: number, limit = 3): WeakBar[] {
  const since = dayStart(now, -14);
  const bars = new Map<string, WeakBar>();
  for (const record of records) {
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

const KEY = "guitauri.history";

/** Sessions that are kept; older ones are dropped. */
const MAX_RECORDS = 1000;

export function loadHistory(): SessionRecord[] {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(stored) ? (stored as SessionRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveHistory(records: readonly SessionRecord[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(records.slice(-MAX_RECORDS)));
  } catch {
    // Without storage the history lasts for this visit.
  }
}
