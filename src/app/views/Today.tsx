import { history, settings } from "../engine";
import {
  bestChanges,
  bestSpeed,
  minutesOn,
  type PracticeRecord,
  streak,
  weakBars,
  weekMinutes,
} from "../history";
import { locale, say, t } from "../i18n";
import { nameOf } from "../library";
import { hrefTo, practise, practiseChanges } from "../store";
import { type PlanItem, planToday } from "../today";

/** The days of a week, Monday first, as the language names them. */
function weekdays(style: "narrow" | "long"): string[] {
  const format = new Intl.DateTimeFormat(locale.value, { weekday: style });
  // The first of January 2024 was a Monday.
  return Array.from({ length: 7 }, (_, i) => format.format(new Date(2024, 0, 1 + i)));
}

function planName(item: PlanItem): string {
  return item.chords === undefined ? nameOf(item.source, item.source) : item.chords.join(" ↔ ");
}

function startItem(item: PlanItem): void {
  if (item.mode === "changes") {
    practiseChanges({ chords: item.chords, seconds: item.seconds });
  } else {
    practise(item.source, { mode: item.mode, speed: item.speed, loop: item.loop, autoSpeed: true });
  }
}

/** The card that takes the player back to what was practised last. */
function Resume({ records, latest }: { records: readonly PracticeRecord[]; latest: PracticeRecord }) {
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
  const plan = planToday(records, now);
  const next = plan.findIndex((item) => !item.done);
  const week = weekMinutes(records, now);
  const tallest = Math.max(goal, ...week);
  const today = (new Date(now).getDay() + 6) % 7;
  const weak = weakBars(records, now);
  const latest = records.length === 0 ? null : records.reduce((a, b) => (b.startedAt > a.startedAt ? b : a));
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
            <h2 id="plan-title">{t("today.plan")}</h2>
            <span class="small muted">
              {t("today.planNote", { minutes: plan.reduce((sum, item) => sum + item.minutes, 0) })}
            </span>
          </div>
          <ol class="plain plan" style={{ marginTop: "14px" }}>
            {plan.map((item, i) => {
              const name = planName(item);
              return (
                <li key={item.source}>
                  <div class={`badge ${item.done ? "done" : i === next ? "next" : ""}`} aria-hidden="true">
                    {item.done ? "✓" : i + 1}
                  </div>
                  <div class="grow">
                    <div style={{ fontSize: "16px", fontWeight: 500 }}>{name}</div>
                    <div class="small muted">{say(item.detail)}</div>
                  </div>
                  <div class="num small muted" style={{ minWidth: "56px" }}>
                    {t("today.minutes", { minutes: item.minutes })}
                  </div>
                  {item.result !== null && <span class="small good">{say(item.result)}</span>}
                  <button
                    type="button"
                    class={`button ${i === next ? "primary" : ""}`}
                    aria-label={t(item.done ? "today.againItem" : "today.startItem", { name })}
                    onClick={() => startItem(item)}
                  >
                    {t(item.done ? "today.again" : "today.start")}
                  </button>
                </li>
              );
            })}
          </ol>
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
