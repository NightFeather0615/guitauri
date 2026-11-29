import { EXERCISES, readChordCheck } from "../exercises";
import {
  bestChanges,
  bestSpeed,
  bestStrum,
  lastStrumTempo,
  strumSource,
  TUNING_SOURCE,
  changesSource,
  dayOf,
  lastRecord,
  type PracticeRecord,
} from "./history";
import type { Message } from "./i18n";
import {
  type Goal,
  newId,
  type Reference,
  type Routine,
  type RoutineItem,
  timedSource,
} from "./routine";

/** How something is to be practised. */
export interface PracticeSetup {
  /**
   * What the records know it by: the id of a piece, {@link changesSource}
   * for a pair of chords, or {@link timedSource} for a timed item.
   */
  source: string;
  mode: "wait" | "tempo" | "changes" | "timed" | "strum" | "tuning";
  /** Strumming: the pattern, the beats of its bar, the tempo and the bars of a run. */
  pattern?: string;
  beats?: number;
  bpm?: number;
  bars?: number;
  /** Tuning: how close to its pitch a string has to be, in cents. */
  cents?: number;
  /** Tempo mode: the speed to begin at, in percent. */
  speed: number;
  /** Tempo mode: whether to loop and speed up. */
  loop: boolean;
  /** Counting changes: the two chords, and how long to count for. */
  chords?: [string, string];
  seconds?: number;
  /** Counting changes: whether every note of a chord is asked for. */
  strict?: boolean;
  /** Timed practice: the item of the routine that the time goes to. */
  item?: string;
  /** A score: what it was called, to name it while it is missing. */
  scoreName?: string;
  /**
   * Whether the chords are the player's to choose: of the pair to change
   * between, or of the chord to check. Whatever is chosen is this entry
   * practised.
   */
  choose?: boolean;
}

/** A plan entry before it is known whether it was practised today. */
interface Planned extends PracticeSetup {
  /** Tells the entries of a plan apart. */
  id: string;
  /** The player's own name for it, or empty to name it after what is practised. */
  title: string;
  /** What it is for, in a few words. */
  detail: Message;
  minutes: number;
  /** A note and links that the player keeps with it. */
  note: string;
  references: readonly Reference[];
}

/** One entry of the plan for a day. */
export interface PlanItem extends Planned {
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
  // With the chords left to the player, changes between any two count, and
  // the check of any chord.
  const practised = (record: PracticeRecord) =>
    item.choose !== true
      ? record.source === item.source
      : item.mode === "changes" || readChordCheck(record.source) !== undefined;
  const today = records.filter(
    (record) => practised(record) && record.mode === item.mode && dayOf(record.startedAt) === dayOf(now),
  );
  if (today.length === 0) {
    return null;
  }
  const sources = [...new Set(today.map((record) => record.source))];
  /** The best of what `measure` finds for each thing that was practised. */
  const best = (measure: (records: readonly PracticeRecord[], source: string) => number | null) =>
    sources.reduce<number | null>((most, source) => {
      const one = measure(today, source);
      return one === null || (most !== null && most >= one) ? most : one;
    }, null);
  if (item.mode === "timed") {
    if (today.some((record) => record.mode === "timed" && record.finished)) {
      return { key: "plan.done" };
    }
    const seconds = today.reduce((sum, record) => sum + record.seconds, 0);
    return { key: "plan.timedPart", params: { minutes: Math.max(1, Math.round(seconds / 60)) } };
  }
  if (item.mode === "strum") {
    // The run in which most strokes came on time says how it went.
    const runs = today.filter((record) => record.mode === "strum" && record.finished && record.strokes > 0);
    const most = runs.reduce<(typeof runs)[number] | null>(
      (top, record) =>
        record.mode === "strum" && (top === null || top.mode !== "strum" || record.hits / record.strokes > top.hits / top.strokes)
          ? record
          : top,
      null,
    );
    return most === null || most.mode !== "strum"
      ? { key: "plan.changesStopped" }
      : { key: "plan.strum", params: { hits: most.hits, strokes: most.strokes } };
  }
  if (item.mode === "tuning") {
    if (today.some((record) => record.mode === "tuning" && record.finished)) {
      return { key: "plan.tuned" };
    }
    const tuned = today.reduce((most, record) => (record.mode === "tuning" ? Math.max(most, record.tuned) : most), 0);
    return { key: "plan.tunedPart", params: { tuned } };
  }
  if (item.mode === "changes") {
    const rate = best(bestChanges);
    return rate === null ? { key: "plan.changesStopped" } : { key: "plan.changes", params: { rate } };
  }
  if (item.mode === "wait") {
    const finished = today.some((record) => record.mode === "wait" && record.done >= record.steps);
    return { key: finished ? "plan.done" : "plan.unfinished" };
  }
  const speed = best(bestSpeed);
  return speed === null ? { key: "plan.noGoodPass" } : { key: "plan.reached", params: { speed } };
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
  // Counting today's own progress would move the plan on while it is worked on.
  const before = records.filter((record) => dayOf(record.startedAt) !== dayOf(now));
  const rest = EXERCISES.filter((exercise) => exercise.id !== WARM_UP);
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
    detail: changesDetail(CHANGES_SECONDS, pair.best),
    minutes: 3,
  });
  return settle(
    setups.map((setup) => ({ ...setup, id: setup.source, title: "", note: "", references: [] })),
    records,
    now,
  );
}

/** What counting changes is for: a first count, or a count to beat. */
function changesDetail(seconds: number, best: number | null): Message {
  return best === null
    ? { key: "plan.changesFirst", params: { seconds } }
    : { key: "plan.changesBeat", params: { seconds, rate: best } };
}

/** Adds to each entry whether it was practised today, and how it went. */
function settle(planned: Planned[], records: readonly PracticeRecord[], now: number): PlanItem[] {
  return planned.map((entry) => {
    const result = describeDone(records, entry, now);
    return { ...entry, done: result !== null, result };
  });
}

function planItem(item: RoutineItem, before: readonly PracticeRecord[], records: readonly PracticeRecord[]): Planned {
  const kept = {
    id: item.id,
    title: item.title,
    minutes: item.minutes,
    note: item.note,
    references: item.references,
  };
  if (item.kind === "piece") {
    const { mode, speed, loop } = item;
    const detail: Message =
      mode === "wait"
        ? { key: "plan.wait" }
        : { key: loop ? "plan.tempoFrom" : "plan.tempoOnce", params: { speed } };
    return { ...kept, source: item.piece, scoreName: item.pieceName, mode, speed, loop, detail, choose: item.choose };
  }
  if (item.kind === "changes") {
    const source = changesSource(item.chords);
    return {
      ...kept,
      source,
      mode: "changes",
      speed: 100,
      loop: false,
      chords: item.chords,
      seconds: item.seconds,
      strict: item.strict,
      choose: item.choose,
      // The best of one pair says nothing where any pair may be chosen.
      detail: item.choose
        ? { key: "plan.changesFirst", params: { seconds: item.seconds } }
        : changesDetail(item.seconds, bestChanges(before, source)),
    };
  }
  if (item.kind === "strum") {
    const { pattern, beats, bars } = item;
    const source = strumSource(pattern, beats);
    // A tempo left to the player begins where the pattern was strummed last,
    // today as well; never strummed, it is left as the strumming screen has it.
    const bpm = item.bpm ?? lastStrumTempo(records, source);
    return {
      ...kept,
      source,
      mode: "strum",
      speed: 100,
      loop: false,
      pattern,
      beats,
      ...(bpm === null ? {} : { bpm }),
      bars,
      detail: item.bpm === null ? { key: "plan.strumOwn", params: { bars } } : { key: "plan.strumAt", params: { bpm: item.bpm, bars } },
    };
  }
  if (item.kind === "tuning") {
    return {
      ...kept,
      source: TUNING_SOURCE,
      mode: "tuning",
      speed: 100,
      loop: false,
      cents: item.cents,
      detail: { key: "plan.tuning", params: { cents: item.cents } },
    };
  }
  return {
    ...kept,
    source: timedSource(item.id),
    mode: "timed",
    speed: 100,
    loop: false,
    item: item.id,
    detail:
      item.bpm === null
        ? { key: "plan.timed" }
        : item.beats === 4
          ? { key: "plan.timedClick", params: { bpm: item.bpm } }
          : { key: "plan.timedClickIn", params: { bpm: item.bpm, beats: item.beats } },
  };
}

/**
 * The plan for the day of `now` as a routine lays it down: its items in
 * their order, each with whether it was practised today.
 */
export function planFromRoutine(
  routine: Routine,
  records: readonly PracticeRecord[],
  now: number,
): PlanItem[] {
  const before = records.filter((record) => dayOf(record.startedAt) !== dayOf(now));
  return settle(
    routine.items.map((item) => planItem(item, before, records)),
    records,
    now,
  );
}

/** How far the player is with a goal of a routine. */
export interface GoalState {
  goal: Goal;
  met: boolean;
  /**
   * For changes, the most a minute so far; for a speed, the highest at which
   * a pass went well; for strumming, the fastest tempo of a run that went
   * well. Null when there is none yet.
   */
  best: number | null;
}

/** The goals of a routine, each with how far the records say the player is. */
export function goalStates(routine: Routine, records: readonly PracticeRecord[]): GoalState[] {
  return routine.goals.map((goal) => {
    if (goal.kind === "check") {
      return { goal, met: goal.met, best: null };
    }
    if (goal.kind === "speed") {
      const best = bestSpeed(records, goal.piece);
      return { goal, met: (best ?? 0) >= goal.speed, best };
    }
    if (goal.kind === "strum") {
      const best = bestStrum(records, strumSource(goal.pattern, goal.beats));
      return { goal, met: (best ?? 0) >= goal.bpm, best };
    }
    const best = bestChanges(records, changesSource(goal.chords));
    return { goal, met: (best ?? 0) >= goal.perMinute, best };
  });
}

/**
 * The entries of a plan as items of a routine, for a routine that begins
 * as a copy of what the app would have planned.
 */
export function itemsFromPlan(plan: readonly PlanItem[]): RoutineItem[] {
  const items: RoutineItem[] = [];
  for (const entry of plan) {
    const base = { id: newId(), title: entry.title, minutes: entry.minutes, note: "", references: [] };
    if (entry.mode === "wait" || entry.mode === "tempo") {
      items.push({
        ...base,
        kind: "piece",
        piece: entry.source,
        pieceName: entry.scoreName ?? "",
        mode: entry.mode,
        speed: entry.speed,
        loop: entry.loop,
        choose: false,
      });
    } else if (entry.mode === "changes" && entry.chords !== undefined) {
      items.push({
        ...base,
        kind: "changes",
        chords: entry.chords,
        seconds: entry.seconds ?? CHANGES_SECONDS,
        strict: entry.strict ?? false,
        choose: false,
      });
    }
  }
  return items;
}
