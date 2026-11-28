import { useSignal } from "@preact/signals";
import { history, settings } from "../engine";
import {
  bestChanges,
  bestSpeed,
  minutesOn,
  type PracticeRecord,
  streak,
  type TimedRecord,
  weakBars,
  weekMinutes,
} from "../history";
import { locale, say, t } from "../i18n";
import { nameOf } from "../library";
import { courseOf, MAX_ROUTINES, nextInCourse, partsOf, type Routine } from "../routine";
import {
  activeRoutine,
  addRoutine,
  changeRoutine,
  hrefTo,
  planFrom,
  practise,
  practiseStrum,
  practiseTuning,
  practiseChanges,
  routines,
} from "../store";
import { goalStates, type PlanItem, planFromRoutine, planToday } from "../today";
import { Importer } from "./Importer";
import { pieceKnown, pieceName, References } from "./items";

/** The days of a week, Monday first, as the language names them. */
function weekdays(style: "narrow" | "long"): string[] {
  const format = new Intl.DateTimeFormat(locale.value, { weekday: style });
  // The first of January 2024 was a Monday.
  return Array.from({ length: 7 }, (_, i) => format.format(new Date(2024, 0, 1 + i)));
}

function planName(item: PlanItem): string {
  if (item.title !== "") {
    return item.title;
  }
  if (item.chords !== undefined) {
    return item.choose === true ? t("plan.anyChanges") : item.chords.join(" ↔ ");
  }
  if (item.mode === "timed") {
    return t("routine.untitled");
  }
  if (item.mode === "strum") {
    return t("strum.named", { pattern: item.pattern ?? "" });
  }
  if (item.mode === "tuning") {
    return t("tuning.title");
  }
  return item.choose === true ? t("plan.anyCheck") : pieceName(item.source, item.scoreName);
}

/** Whether there is anything to open for an entry of the plan. */
function canStart(item: PlanItem): boolean {
  return item.mode !== "wait" && item.mode !== "tempo" ? true : pieceKnown(item.source);
}

function startItem(item: PlanItem): void {
  if (item.mode === "timed") {
    location.hash = hrefTo("timer", item.item ?? "");
  } else if (item.mode === "changes") {
    practiseChanges({
      chords: item.chords,
      seconds: item.seconds,
      ...(item.strict === undefined ? {} : { strict: item.strict }),
    });
  } else if (item.mode === "strum") {
    practiseStrum({
      ...(item.pattern === undefined ? {} : { pattern: item.pattern }),
      ...(item.beats === undefined ? {} : { beats: item.beats }),
      ...(item.bpm === undefined ? {} : { bpm: item.bpm }),
      ...(item.bars === undefined ? {} : { bars: item.bars }),
    });
  } else if (item.mode === "tuning") {
    practiseTuning(item.cents);
  } else {
    practise(item.source, { mode: item.mode, speed: item.speed, loop: item.loop, autoSpeed: true });
  }
}

function routineName(routine: Routine): string {
  return routine.name === "" ? t("routine.unnamed") : routine.name;
}

/**
 * What the routine works towards and how far the player is, and the way
 * on to the routine after it. The goals are a guide: the way on is open
 * whether they are reached or not.
 */
function Goals({ routine, records }: { routine: Routine; records: readonly PracticeRecord[] }) {
  const states = goalStates(routine, records);
  const next = nextInCourse(routines.value, routine.id);
  if (states.length === 0 && next === null) {
    return null;
  }
  const met = states.filter((state) => state.met).length;
  const allMet = states.length > 0 && met === states.length;
  const tick = (id: string, to: boolean) =>
    changeRoutine(routine.id, {
      goals: routine.goals.map((goal) => (goal.id === id && goal.kind === "check" ? { ...goal, met: to } : goal)),
    });
  return (
    <div class="goals stack">
      {states.length > 0 && (
        <>
          <div class="row spread">
            <h3 id="goals-title">{t("today.goals")}</h3>
            <span class="small muted" id="goals-met">
              {t("today.goalsMet", { met, count: states.length })}
            </span>
          </div>
          <ul class="plain stack" style={{ gap: "8px" }} aria-labelledby="goals-title">
            {states.map(({ goal, met: reached, best }) =>
              goal.kind === "check" ? (
                <li key={goal.id}>
                  <label class="row check">
                    <input type="checkbox" checked={goal.met} onChange={(event) => tick(goal.id, event.currentTarget.checked)} />
                    <span class="grow">{goal.label}</span>
                  </label>
                </li>
              ) : goal.kind === "strum" ? (
                <li key={goal.id} class="row">
                  <div class={`badge ${reached ? "done" : ""}`} aria-hidden="true">
                    {reached ? "✓" : ""}
                  </div>
                  <span class="grow" style={{ flexBasis: "160px" }}>
                    {t("goal.strum", { pattern: goal.pattern, bpm: goal.bpm })}
                    <span class="sr-only">{reached ? `, ${t("goal.reached")}` : ""}</span>
                  </span>
                  <span class={`small num ${reached ? "good" : "muted"}`}>
                    {best === null ? t("goal.noRun") : t("goal.bestStrum", { bpm: best })}
                  </span>
                  <button
                    type="button"
                    class="button"
                    aria-label={t("library.practiseItem", { name: t("strum.named", { pattern: goal.pattern }) })}
                    onClick={() => practiseStrum({ pattern: goal.pattern, beats: goal.beats, bpm: goal.bpm })}
                  >
                    {t("library.practise")}
                  </button>
                </li>
              ) : goal.kind === "speed" ? (
                <li key={goal.id} class="row">
                  <div class={`badge ${reached ? "done" : ""}`} aria-hidden="true">
                    {reached ? "✓" : ""}
                  </div>
                  <span class="grow" style={{ flexBasis: "160px" }}>
                    {t("goal.speed", { piece: pieceName(goal.piece, goal.pieceName), speed: goal.speed })}
                    <span class="sr-only">{reached ? `, ${t("goal.reached")}` : ""}</span>
                  </span>
                  <span class={`small num ${reached ? "good" : "muted"}`}>
                    {best === null ? t("goal.noPass") : t("goal.bestSpeed", { speed: best })}
                  </span>
                  <button
                    type="button"
                    class="button"
                    disabled={!pieceKnown(goal.piece)}
                    aria-label={t("library.practiseItem", { name: pieceName(goal.piece, goal.pieceName) })}
                    onClick={() => practise(goal.piece, { mode: "tempo", speed: goal.speed, loop: true, autoSpeed: false })}
                  >
                    {t("library.practise")}
                  </button>
                </li>
              ) : (
                <li key={goal.id} class="row">
                  <div class={`badge ${reached ? "done" : ""}`} aria-hidden="true">
                    {reached ? "✓" : ""}
                  </div>
                  <span class="grow" style={{ flexBasis: "160px" }}>
                    {t("goal.changes", { chords: goal.chords.join(" ↔ "), rate: goal.perMinute })}
                    <span class="sr-only">{reached ? `, ${t("goal.reached")}` : ""}</span>
                  </span>
                  <span class={`small num ${reached ? "good" : "muted"}`}>
                    {best === null ? t("goal.none") : t("goal.best", { rate: best })}
                  </span>
                  <button
                    type="button"
                    class="button"
                    aria-label={t("goal.countPair", { chords: goal.chords.join(" ↔ ") })}
                    onClick={() => practiseChanges({ chords: goal.chords, seconds: 60 })}
                  >
                    {t("goal.count")}
                  </button>
                </li>
              ),
            )}
          </ul>
          <p class="small muted">{t("today.goalsNote")}</p>
        </>
      )}
      {next !== null && (
        <div class="row">
          <span class="grow small good" style={{ flexBasis: "160px" }}>
            {allMet ? t("today.allMet") : ""}
          </span>
          <button type="button" id="move-on" class={`button ${allMet ? "primary" : ""}`} onClick={() => planFrom(next.id)}>
            {t("today.moveOn", { name: routineName(next) })}
          </button>
        </div>
      )}
    </div>
  );
}

/** The card that takes the player back to what was practised last. */
function Resume({
  records,
  latest,
}: {
  records: readonly PracticeRecord[];
  latest: Exclude<PracticeRecord, TimedRecord>;
}) {
  let detail: string;
  let resume: () => void;
  if (latest.mode === "changes") {
    const best = bestChanges(records, latest.source);
    detail = best === null ? "" : t("today.bestChanges", { rate: best });
    resume = () => practiseChanges({ chords: latest.chords });
  } else {
    const best = bestSpeed(records, latest.source);
    detail =
      (best === null ? t("today.noGoodPass") : t("today.bestSpeed", { speed: best })) +
      (latest.mode === "wait" ? ` · ${t("today.lastWait")}` : "");
    resume = () => practise(latest.source, best === null ? {} : { mode: "tempo", speed: best, loop: true });
  }
  return (
    <section class="card row" aria-labelledby="resume-title">
      <div class="grow">
        <h2 id="resume-title" class="small muted" style={{ fontWeight: 500, fontSize: "13px" }}>
          {t("today.resume")}
        </h2>
        <div style={{ fontSize: "18px", fontWeight: 700 }}>{nameOf(latest.source, latest.name)}</div>
        <div class="small muted">{detail}</div>
      </div>
      <button type="button" class="button" onClick={resume}>
        {t("today.continue")}
      </button>
    </section>
  );
}

export function Today() {
  const now = Date.now();
  const records = history.value;
  const goal = settings.value.dailyGoalMinutes;
  const minutes = Math.round(minutesOn(records, now));
  const all = routines.value.routines;
  const routine = activeRoutine();
  const courses = routines.value.courses;
  const course = routine === null ? null : courseOf(routines.value, routine.id);
  const plan = routine === null ? planToday(records, now) : planFromRoutine(routine, records, now);
  /** Whether a routine could not be added for want of room. */
  const full = useSignal(false);
  const create = () => {
    const made = addRoutine("");
    full.value = made === null;
    if (made !== null) {
      location.hash = hrefTo("routine", made.id);
    }
  };
  const next = plan.findIndex((item) => !item.done);
  const week = weekMinutes(records, now);
  const tallest = Math.max(goal, ...week);
  const today = (new Date(now).getDay() + 6) % 7;
  const weak = weakBars(records, now);
  // Timed practice is taken up again from the plan, which knows its item.
  const judged = records.filter((record) => record.mode !== "timed");
  const latest = judged.length === 0 ? null : judged.reduce((a, b) => (b.startedAt > a.startedAt ? b : a));
  const letters = weekdays("narrow");
  const names = weekdays("long");
  const date = new Intl.DateTimeFormat(locale.value, { month: "long", day: "numeric", weekday: "long" });

  return (
    <div class="column" style={{ gap: "24px" }}>
      <header class="row" style={{ alignItems: "flex-end" }}>
        <div class="grow">
          <div class="small muted">{date.format(now)}</div>
          <h1>{t("today.title")}</h1>
        </div>
        <div class="row" style={{ gap: "28px" }}>
          <div>
            <div class="figure">
              {minutes} <small class="muted">{t("today.ofGoal", { goal })}</small>
            </div>
            <div class="small muted">{t("today.practised")}</div>
          </div>
          <div>
            <div class="figure">
              {streak(records, now)} <small class="muted">{t("today.days")}</small>
            </div>
            <div class="small muted">{t("today.streak")}</div>
          </div>
        </div>
      </header>

      <div class="cards" style={{ alignItems: "flex-start" }}>
        <section class="card" style={{ flex: "2 1 520px" }} aria-labelledby="plan-title">
          <div class="row spread">
            <div>
              {course !== null && (
                <a class="small muted" id="plan-course" href={hrefTo("course", course.id)}>
                  {course.name === "" ? t("course.unnamed") : course.name}
                </a>
              )}
              <h2 id="plan-title">{routine === null ? t("today.plan") : routineName(routine)}</h2>
            </div>
            <span class="small muted">
              {t(routine === null ? "today.planNote" : "today.routineNote", {
                minutes: plan.reduce((sum, item) => sum + item.minutes, 0),
              })}
            </span>
          </div>
          <div class="row" style={{ marginTop: "12px" }}>
            {all.length > 0 && (
              <label class="field">
                {t("today.planFrom")}
                <select
                  id="plan-source"
                  value={routine?.id ?? ""}
                  onChange={(event) => planFrom(event.currentTarget.value === "" ? null : event.currentTarget.value)}
                >
                  <option value="">{t("today.automatic")}</option>
                  {all
                    .filter((one) => courseOf(routines.value, one.id) === null)
                    .map((one) => (
                      <option key={one.id} value={one.id}>
                        {routineName(one)}
                      </option>
                    ))}
                  {courses.map((one) => (
                    <optgroup key={one.id} label={one.name === "" ? t("course.unnamed") : one.name}>
                      {partsOf(routines.value, one).map((part) => (
                        <option key={part.id} value={part.id}>
                          {routineName(part)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            )}
            {routine !== null && (
              <a id="edit-routine" class="button" href={hrefTo("routine", routine.id)}>
                {t("today.editRoutine")}
              </a>
            )}
            <button type="button" id="new-routine" class="button" onClick={create}>
              {t("today.newRoutine")}
            </button>
            <Importer id="import-routine" label={t("today.importRoutine")} />
          </div>
          {full.value && (
            <div class="message" role="alert" style={{ marginTop: "12px" }}>
              {t("pack.full", { count: MAX_ROUTINES })}
            </div>
          )}
          {routine !== null && routine.references.length > 0 && (
            <div class="stack" style={{ gap: "6px", marginTop: "14px" }}>
              <div class="small muted">{t("routine.lessons")}</div>
              <References references={routine.references} />
            </div>
          )}
          {plan.length === 0 && (
            <p class="small muted" style={{ marginTop: "14px" }}>
              {t("today.emptyRoutine")}
            </p>
          )}
          <ol class="plain plan" style={{ marginTop: "14px" }}>
            {plan.map((item, i) => {
              const name = planName(item);
              return (
                <li key={item.id}>
                  <div class={`badge ${item.done ? "done" : i === next ? "next" : ""}`} aria-hidden="true">
                    {item.done ? "✓" : i + 1}
                  </div>
                  <div class="grow stack" style={{ gap: "6px" }}>
                    <div>
                      <div style={{ fontSize: "16px", fontWeight: 500 }}>{name}</div>
                      <div class="small muted">{say(item.detail)}</div>
                    </div>
                    {item.note !== "" && <div class="small note">{item.note}</div>}
                    <References references={item.references} />
                  </div>
                  <div class="num small muted" style={{ minWidth: "56px" }}>
                    {t("today.minutes", { minutes: item.minutes })}
                  </div>
                  {item.result !== null && <span class="small good">{say(item.result)}</span>}
                  <button
                    type="button"
                    class={`button ${i === next ? "primary" : ""}`}
                    aria-label={t(item.done ? "today.againItem" : "today.startItem", { name })}
                    disabled={!canStart(item)}
                    onClick={() => startItem(item)}
                  >
                    {t(item.done ? "today.again" : "today.start")}
                  </button>
                </li>
              );
            })}
          </ol>
          {routine !== null && <Goals routine={routine} records={records} />}
        </section>

        <div class="stack" style={{ flex: "1 1 300px", gap: "20px" }}>
          <section class="card stack" aria-labelledby="week-title">
            <h2 id="week-title">{t("today.week")}</h2>
            <div
              class="week"
              role="img"
              aria-label={t("today.weekLabel", {
                days: week.map((value, i) => `${names[i]} ${Math.round(value)}`).join(", "),
              })}
            >
              {week.map((value, i) => (
                <div key={i}>
                  <div
                    class={`bar ${i === today ? "today" : value >= goal ? "met" : ""}`}
                    style={{ height: `${(value / tallest) * 100}%` }}
                  />
                  {letters[i]}
                </div>
              ))}
            </div>
            <div class="small muted">
              {t("today.goalNote", { goal, days: week.filter((value) => value >= goal).length })}
            </div>
          </section>

          <section class="card stack" aria-labelledby="weak-title">
            <h2 id="weak-title">{t("today.weak")}</h2>
            {weak.length === 0 ? (
              <p class="small muted">{t("today.weakEmpty")}</p>
            ) : (
              <ul class="plain stack" style={{ gap: "12px" }}>
                {weak.map((bar) => (
                  <li key={`${bar.source}-${bar.bar}`}>
                    <a
                      href={hrefTo("practice", bar.source)}
                      onClick={(event) => {
                        event.preventDefault();
                        practise(bar.source, { mode: "tempo", from: bar.bar - 1, to: bar.bar - 1, loop: true });
                      }}
                    >
                      <div style={{ fontWeight: 500 }}>
                        {t("today.weakBar", { name: nameOf(bar.source, bar.name), bar: bar.bar })}
                      </div>
                    </a>
                    <div class="small muted">{t("today.weakDetail", { hits: bar.hits, steps: bar.steps })}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {latest !== null && <Resume records={records} latest={latest} />}
    </div>
  );
}
