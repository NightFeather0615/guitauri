import { EXERCISES } from "../exercises";
import { bestSpeed, dayOf, lastSession, type SessionRecord } from "./history";

/** How a piece is to be practised. */
export interface PracticeSetup {
  source: string;
  mode: "wait" | "tempo";
  /** Tempo mode: the speed to begin at, in percent. */
  speed: number;
  /** Tempo mode: whether to loop and speed up. */
  loop: boolean;
}

/** One entry of the plan for a day. */
export interface PlanItem extends PracticeSetup {
  name: string;
  /** What it is for, in a few words. */
  detail: string;
  minutes: number;
  /** Whether it was practised today, and how it went. */
  done: boolean;
  result: string;
}

/** Speed in percent at which a piece is begun in tempo mode. */
const FIRST_SPEED = 60;

/** The exercise played first, to warm up. */
const WARM_UP = "open-strings";

function describeDone(records: readonly SessionRecord[], item: PracticeSetup, now: number): string | null {
  const today = records.filter(
    (record) =>
      record.source === item.source && record.mode === item.mode && dayOf(record.startedAt) === dayOf(now),
  );
  if (today.length === 0) {
    return null;
  }
  if (item.mode === "wait") {
    return today.some((record) => record.done >= record.steps) ? "完成" : "練過，還沒彈完";
  }
  const best = bestSpeed(today, item.source);
  return best === null ? "練過，還沒有一輪命中九成" : `到 ${best}%`;
}

/**
 * The plan for the day of `now`, from the built-in exercises and what has
 * been practised: a warm-up, the first exercise not yet mastered at full
 * speed, and the one after it.
 */
export function planToday(records: readonly SessionRecord[], now: number): PlanItem[] {
  const setups: (PracticeSetup & { detail: string; minutes: number })[] = [
    { source: WARM_UP, mode: "wait", speed: 100, loop: false, detail: "等待模式 · 暖身", minutes: 2 },
  ];
  const rest = EXERCISES.filter((exercise) => exercise.id !== WARM_UP);
  // Counting today's own progress would move the plan on while it is worked on.
  const before = records.filter((record) => dayOf(record.startedAt) !== dayOf(now));
  const focus = rest.findIndex((exercise) => (bestSpeed(before, exercise.id) ?? 0) < 100);
  for (const exercise of focus < 0 ? [] : rest.slice(focus, focus + 2)) {
    const best = bestSpeed(before, exercise.id);
    if (best === null && lastSession(before, exercise.id) === null) {
      setups.push({
        source: exercise.id,
        mode: "wait",
        speed: 100,
        loop: false,
        detail: "等待模式 · 第一次先不管速度",
        minutes: 5,
      });
    } else {
      const speed = best ?? FIRST_SPEED;
      setups.push({
        source: exercise.id,
        mode: "tempo",
        speed,
        loop: true,
        detail: `節拍模式 · 從 ${speed}% 開始循環加速`,
        minutes: 6,
      });
    }
  }
  return setups.map((setup) => {
    const result = describeDone(records, setup, now);
    return {
      ...setup,
      name: EXERCISES.find((exercise) => exercise.id === setup.source)?.name ?? setup.source,
      done: result !== null,
      result: result ?? "",
    };
  });
}
