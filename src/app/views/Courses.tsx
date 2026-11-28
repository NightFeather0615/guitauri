import { useSignal } from "@preact/signals";
import { download } from "../download";
import { history } from "../engine";
import { t } from "../i18n";
import { packFileName, writePack } from "../pack";
import { type Course as CourseData, courseOf, MAX_COURSES, partsOf, type Routine } from "../routine";
import {
  addCourse,
  addRoutine,
  addToCourse,
  changeCourse,
  hrefTo,
  planFrom,
  removeCourse,
  route,
  routines,
  takeFromCourse,
} from "../store";
import { goalStates } from "../today";
import { Importer } from "./Importer";

function courseName(course: CourseData): string {
  return course.name === "" ? t("course.unnamed") : course.name;
}

function routineName(routine: Routine): string {
  return routine.name === "" ? t("routine.unnamed") : routine.name;
}

/** Of the goals of a routine, how many there are and how many are reached. */
function goalsOf(routine: Routine): { goals: number; met: number } {
  const states = goalStates(routine, history.value);
  return { goals: states.length, met: states.filter((state) => state.met).length };
}

/**
 * Where the player is in a course: the part the day is planned from, if it
 * is one of this course; otherwise the first part with a goal that is not
 * reached; otherwise the first.
 */
function currentPart(parts: Routine[]): Routine | undefined {
  const active = routines.value.active;
  return (
    parts.find((part) => part.id === active) ??
    parts.find((part) => {
      const { goals, met } = goalsOf(part);
      return met < goals;
    }) ??
    parts[0]
  );
}

/** Plans the day from a part of a course and shows the plan. */
function practise(part: Routine): void {
  planFrom(part.id);
  location.hash = hrefTo("today");
}

/** The courses that are there, each with how far the player is. */
export function Courses() {
  const all = routines.value;
  const full = all.courses.length >= MAX_COURSES;
  const create = () => {
    const made = addCourse("");
    if (made !== null) {
      location.hash = hrefTo("course", made.id);
    }
  };
  return (
    <div class="column">
      <header class="row">
        <h1 class="grow">{t("nav.courses")}</h1>
        <button type="button" id="new-course" class="button" disabled={full} onClick={create}>
          {t("course.new")}
        </button>
        <Importer id="import-course" label={t("course.import")} primary />
      </header>
      <p class="muted">{t("course.intro")}</p>
      {all.courses.length === 0 ? (
        <div class="card stack">
          <div style={{ fontWeight: 700 }}>{t("course.none")}</div>
          <p class="small muted">{t("course.noneNote")}</p>
        </div>
      ) : (
        <ul class="plain stack" id="courses">
          {all.courses.map((course) => {
            const parts = partsOf(all, course);
            const withGoals = parts.filter((part) => goalsOf(part).goals > 0);
            const reached = withGoals.filter((part) => {
              const { goals, met } = goalsOf(part);
              return met === goals;
            }).length;
            const now = currentPart(parts);
            return (
              <li key={course.id} class="card row course-card">
                <div class="grow stack" style={{ gap: "6px", flexBasis: "320px" }}>
                  <a class="course-name" href={hrefTo("course", course.id)}>
                    {courseName(course)}
                  </a>
                  <div class="small muted">
                    {t("course.parts", { count: parts.length })}
                    {withGoals.length > 0 && ` · ${t("course.reached", { reached, count: withGoals.length })}`}
                  </div>
                  {withGoals.length > 0 && (
                    <div class="meter" aria-hidden="true">
                      <div style={{ width: `${(reached / withGoals.length) * 100}%`, background: "var(--hit-fill)" }} />
                    </div>
                  )}
                  {now !== undefined && <div class="small">{t("course.now", { name: routineName(now) })}</div>}
                </div>
                {now !== undefined && (
                  <button type="button" class="button primary" onClick={() => practise(now)}>
                    {t("today.continue")}
                  </button>
                )}
                <a class="button" href={hrefTo("course", course.id)}>
                  {t("course.manage")}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Arrow({ up }: { up: boolean }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d={up ? "M12 19V5M6 11l6-6 6 6" : "M12 5v14M6 13l6 6 6-6"} />
    </svg>
  );
}

/** One course: its name, its parts in order, and what can be done with them. */
function CourseEditor({ course }: { course: CourseData }) {
  const all = routines.value;
  const parts = partsOf(all, course);
  const confirming = useSignal(false);
  const now = currentPart(parts);
  // Routines that are parts of no course, to take in.
  const loose = all.routines.filter((routine) => courseOf(all, routine.id) === null);
  const chosen = useSignal("");
  const move = (from: number, to: number) => {
    const next = [...course.routines];
    next.splice(to, 0, ...next.splice(from, 1));
    changeCourse(course.id, { routines: next });
  };
  const newPart = () => {
    const made = addRoutine("");
    if (made !== null) {
      addToCourse(course.id, made.id);
      location.hash = hrefTo("routine", made.id);
    }
  };
  return (
    <div class="column">
      <header class="row">
        <div class="grow">
          <div class="small muted">
            <a class="muted" href={hrefTo("courses")}>
              {t("nav.courses")}
            </a>
          </div>
          <h1>{courseName(course)}</h1>
        </div>
        <button
          type="button"
          id="course-export"
          class="button"
          disabled={parts.length === 0}
          onClick={() =>
            download(new Blob([writePack(parts, course.name)], { type: "application/json" }), packFileName(course.name))
          }
        >
          {t("course.export")}
        </button>
        <a class="button primary" href={hrefTo("courses")}>
          {t("routine.done")}
        </a>
      </header>

      <section class="card stack" aria-label={t("course.title")}>
        <label class="field vertical">
          {t("course.name")}
          <input
            id="course-name"
            type="text"
            maxLength={120}
            value={course.name}
            placeholder={t("course.unnamed")}
            onChange={(event) => changeCourse(course.id, { name: event.currentTarget.value.trim() })}
          />
        </label>
      </section>

      <section class="card stack" aria-labelledby="parts-title">
        <div class="row spread">
          <h2 id="parts-title">{t("course.partsTitle")}</h2>
          <span class="small muted">{t("course.parts", { count: parts.length })}</span>
        </div>
        {parts.length === 0 ? (
          <p class="small muted">{t("course.empty")}</p>
        ) : (
          <ol class="plain plan" id="parts">
            {parts.map((part, i) => {
              const { goals, met } = goalsOf(part);
              const done = goals > 0 && met === goals;
              const minutes = part.items.reduce((sum, item) => sum + item.minutes, 0);
              return (
                <li key={part.id}>
                  <div class={`badge ${done ? "done" : part.id === now?.id ? "next" : ""}`} aria-hidden="true">
                    {done ? "✓" : i + 1}
                  </div>
                  <div class="grow" style={{ flexBasis: "220px", minWidth: 0 }}>
                    <div style={{ fontSize: "16px", fontWeight: 500 }}>{routineName(part)}</div>
                    <div class="small muted">
                      {t("routine.summary", { count: part.items.length, minutes })}
                      {goals > 0 && ` · ${t("today.goalsMet", { met, count: goals })}`}
                      {part.id === all.active && ` · ${t("course.planned")}`}
                    </div>
                  </div>
                  <div class="row" style={{ gap: "6px" }}>
                    <button
                      type="button"
                      class="button square"
                      disabled={i === 0}
                      aria-label={t("course.moveUp", { name: routineName(part) })}
                      onClick={() => move(i, i - 1)}
                    >
                      <Arrow up />
                    </button>
                    <button
                      type="button"
                      class="button square"
                      disabled={i === parts.length - 1}
                      aria-label={t("course.moveDown", { name: routineName(part) })}
                      onClick={() => move(i, i + 1)}
                    >
                      <Arrow up={false} />
                    </button>
                    <button
                      type="button"
                      class="button"
                      aria-label={t("course.takeOutOf", { name: routineName(part) })}
                      onClick={() => takeFromCourse(part.id)}
                    >
                      {t("course.takeOut")}
                    </button>
                    <a class="button" href={hrefTo("routine", part.id)}>
                      {t("course.edit")}
                    </a>
                    <button type="button" class={`button ${part.id === now?.id ? "primary" : ""}`} onClick={() => practise(part)}>
                      {t("library.practise")}
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        <div class="row">
          <button type="button" id="new-part" class="button" onClick={newPart}>
            {t("course.newPart")}
          </button>
          {loose.length > 0 && (
            <>
              <label class="field">
                <span class="sr-only">{t("course.takeIn")}</span>
                <select
                  id="loose-routine"
                  value={chosen.value}
                  onChange={(event) => {
                    chosen.value = event.currentTarget.value;
                  }}
                >
                  <option value="">{t("course.takeIn")}</option>
                  {loose.map((routine) => (
                    <option key={routine.id} value={routine.id}>
                      {routineName(routine)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                id="take-in"
                class="button"
                disabled={chosen.value === ""}
                onClick={() => {
                  addToCourse(course.id, chosen.value);
                  chosen.value = "";
                }}
              >
                {t("course.add")}
              </button>
            </>
          )}
        </div>
        <p class="small muted">{t("course.takeOutNote")}</p>
      </section>

      <section class="card row">
        {confirming.value ? (
          <>
            <span class="grow" style={{ flexBasis: "220px" }}>
              {t("course.removeSure", { count: parts.length })}
            </span>
            <button
              type="button"
              id="course-remove-yes"
              class="button"
              onClick={() => {
                removeCourse(course.id);
                location.hash = hrefTo("courses");
              }}
            >
              {t("routine.removeYes")}
            </button>
            <button
              type="button"
              class="button"
              onClick={() => {
                confirming.value = false;
              }}
            >
              {t("routine.removeNo")}
            </button>
          </>
        ) : (
          <button
            type="button"
            id="course-remove"
            class="button"
            onClick={() => {
              confirming.value = true;
            }}
          >
            {t("course.remove")}
          </button>
        )}
      </section>
    </div>
  );
}

export function Course() {
  const course = routines.value.courses.find((one) => one.id === route.value.arg);
  if (course === undefined) {
    return (
      <div class="column">
        <div class="message" role="alert">
          {t("course.gone")}
        </div>
        <a class="button" href={hrefTo("courses")}>
          {t("nav.courses")}
        </a>
      </div>
    );
  }
  return <CourseEditor key={course.id} course={course} />;
}
