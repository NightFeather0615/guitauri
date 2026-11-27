import { EXERCISES } from "../exercises";
import {
  bestChanges,
  bestSpeed,
  changesSource,
  dayOf,
  lastRecord,
  type PracticeRecord,
} from "./history";
import type { Message } from "./i18n";

/** How something is to be practised. */
export interface PracticeSetup {
  /** An exercise id, or {@link changesSource} for a pair of chords. */
  source: string;
  mode: "wait" | "tempo" | "changes";
  /** Tempo mode: the speed to begin at, in percent. */
  speed: number;
  /** Tempo mode: whether to loop and speed up. */
  loop: boolean;
  /** Counting changes: the two chords, and how long to count for. */
  chords?: [string, string];
  seconds?: number;
}

/** One entry of the plan for a day. */
export interface PlanItem extends PracticeSetup {
  /** What it is for, in a few words. */
  detail: Message;
  minutes: number;
  /** Whether it was practised today, and how it went. */
  done: boolean;
  result: Message | null;
}

/** Speed in percent at which a piece is begun in tempo mode. */
const FIRST_SPEED = 60;

/** The exercise played first, to warm up. */
const WARM_UP = "open-strings";

/**
 * Pairs of chords to change between, in the order they are taken up: first
 * among the three chords most players begin with, then on to the others.
 */
export const CHANGE_PAIRS: readonly [string, string][] = [
  ["A", "D"],
  ["D", "E"],
  ["A", "E"],
  ["Am", "E"],
  ["Am", "Em"],
  ["Am", "Dm"],
  ["Em", "D"],
  ["G", "C"],
  ["C", "Am"],
  ["G", "D"],
  ["G", "Em"],
  ["C", "D"],
];

/**
 * Changes a minute at which a pair of chords no longer holds the player up,
 * so that the plan moves on to the next pair.
 */
export const FLUENT_CHANGES = 40;

/** How long changes are counted for when the plan asks for it, in seconds. */
const CHANGES_SECONDS = 60;

function describeDone(
  records: readonly PracticeRecord[],
  item: PracticeSetup,
  now: number,
): Message | null {
  const today = records.filter(
    (record) =>
      record.source === item.source && record.mode === item.mode && dayOf(record.startedAt) === dayOf(now),
  );
  if (today.length === 0) {
    return null;
  }
  if (item.mode === "changes") {
    const best = bestChanges(today, item.source);
    return best === null ? { key: "plan.changesStopped" } : { key: "plan.changes", params: { rate: best } };
  }
  if (item.mode === "wait") {
    const finished = today.some((record) => record.mode === "wait" && record.done >= record.steps);
    return { key: finished ? "plan.done" : "plan.unfinished" };
  }
  const best = bestSpeed(today, item.source);
  return best === null ? { key: "plan.noGoodPass" } : { key: "plan.reached", params: { speed: best } };
}

/** The pair of chords to count changes with, given what was practised. */
function pairToPractise(before: readonly PracticeRecord[]): { chords: [string, string]; best: number | null } {
  const pairs = CHANGE_PAIRS.map((chords) => ({ chords, best: bestChanges(before, changesSource(chords)) }));
  return (
    pairs.find((pair) => (pair.best ?? 0) < FLUENT_CHANGES) ??
    pairs.reduce((a, b) => ((b.best ?? 0) < (a.best ?? 0) ? b : a))
  );
}

/**
 * The plan for the day of `now`, from the built-in exercises and what has
 * been practised: a warm-up, the first exercise not yet mastered at full
 * speed, the one after it, and changes between the first two chords that do
 * not yet follow each other fluently.
 */
export function planToday(records: readonly PracticeRecord[], now: number): PlanItem[] {
  const setups: (PracticeSetup & { detail: Message; minutes: number })[] = [
    { source: WARM_UP, mode: "wait", speed: 100, loop: false, detail: { key: "plan.warmUp" }, minutes: 2 },
  ];
  const rest = EXERCISES.filter((exercise) => exercise.id !== WARM_UP);
  // Counting today's own progress would move the plan on while it is worked on.
  const before = records.filter((record) => dayOf(record.startedAt) !== dayOf(now));
  const focus = rest.findIndex((exercise) => (bestSpeed(before, exercise.id) ?? 0) < 100);
  for (const exercise of focus < 0 ? [] : rest.slice(focus, focus + 2)) {
    const best = bestSpeed(before, exercise.id);
    if (best === null && lastRecord(before, exercise.id) === null) {
      setups.push({
        source: exercise.id,
        mode: "wait",
        speed: 100,
        loop: false,
        detail: { key: "plan.firstTime" },
        minutes: 5,
      });
    } else {
      const speed = best ?? FIRST_SPEED;
      setups.push({
        source: exercise.id,
        mode: "tempo",
        speed,
        loop: true,
        detail: { key: "plan.tempoFrom", params: { speed } },
        minutes: 6,
      });
    }
  }
  const pair = pairToPractise(before);
  setups.push({
    source: changesSource(pair.chords),
    mode: "changes",
    speed: 100,
    loop: false,
    chords: pair.chords,
    seconds: CHANGES_SECONDS,
    detail:
      pair.best === null
        ? { key: "plan.changesFirst", params: { seconds: CHANGES_SECONDS } }
        : { key: "plan.changesBeat", params: { seconds: CHANGES_SECONDS, rate: pair.best } },
    minutes: 3,
  });
  return setups.map((setup) => {
    const result = describeDone(records, setup, now);
    return { ...setup, done: result !== null, result };
  });
}
