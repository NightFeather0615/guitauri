import {
  history,
  metronomeTick,
  SHORTEST_TIMED,
  startTimed,
  stopTimed,
  timedLeft,
  timedPhase,
  timedSeconds,
  timedShare,
} from "../engine";
import { dayOf } from "../history";
import { t } from "../i18n";
import { findItem, timedSource } from "../routine";
import { hrefTo, route, routines } from "../store";
import { clock, itemName, References } from "./items";

/**
 * Practice that is not judged: the time an item of a routine is given runs
 * down, with the metronome if the item asks for one.
 */
export function Timer() {
  const found = findItem(routines.value, route.value.arg);
  if (found === null || found.item.kind !== "timed") {
    return (
      <div class="column">
        <h1>{t("timer.stage")}</h1>
        <div class="message" role="alert">
          {t("timer.notFound")}
        </div>
        <div>
          <a class="button" href={hrefTo("today")}>
            {t("timer.back")}
          </a>
        </div>
      </div>
    );
  }
  const { routine, item } = found;
  const phase = timedPhase.value;
  const running = phase === "running";
  const over = phase === "finished" || phase === "stopped";
  const planned = item.minutes * 60;
  const name = itemName(item);
  const now = Date.now();
  const today = history.value
    .filter((record) => record.source === timedSource(item.id) && dayOf(record.startedAt) === dayOf(now))
    .reduce((sum, record) => sum + record.seconds, 0);
  const start = () => startTimed({ item: item.id, name, seconds: planned, bpm: item.bpm, beats: item.beats });

  let status = t("timer.ready", { minutes: item.minutes });
  if (running) {
    status = t("timer.running");
  } else if (phase === "finished") {
    status = t("practice.finished");
  } else if (phase === "stopped") {
    status = t("practice.stopped");
  }

  return (
    <div class="column">
      <header class="row">
        <div class="grow">
          <div class="small muted">
            <a class="muted" href={hrefTo("today")}>
              {t("nav.today")}
            </a>{" "}
            / {routine.name === "" ? t("routine.unnamed") : routine.name}
          </div>
          <h1 id="timer-title">{name}</h1>
        </div>
      </header>

      <section class="card timer" aria-label={t("timer.stage")}>
        <div class="small muted" id="timer-status" role="status">
          {status}
        </div>
        <div class="big" id="timer-left" role="timer">
          {clock(running ? timedLeft.value : over ? 0 : planned)}
        </div>
        <div class="meter" aria-hidden="true">
          <div style={{ width: `${((running ? timedShare.value : over ? 1 : 0) * 100).toFixed(1)}%` }} />
        </div>
        {item.bpm !== null && (
          <div class="row small muted" style={{ gap: "8px" }}>
            <div class={`lamp ${running && metronomeTick.value ? "on" : ""}`} aria-hidden="true" />
            {t(item.beats === 4 ? "timer.metronome" : "timer.metronomeIn", { bpm: item.bpm, beats: item.beats })}
          </div>
        )}
        {running ? (
          <button type="button" id="timer-start" class="button primary large" onClick={stopTimed}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
              <rect x="1" y="1" width="12" height="12" rx="2" fill="currentColor" />
            </svg>
            {t("timer.stop")}
          </button>
        ) : (
          <button type="button" id="timer-start" class="button primary large" onClick={start}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
              <path d="M2 1l11 6-11 6z" fill="currentColor" />
            </svg>
            {t(over ? "practice.again" : "common.start")}
          </button>
        )}
        <p class="small muted">{t("timer.note")}</p>
      </section>

      {over && (
        <section class="card row" aria-label={t("practice.results")}>
          <div class="grow">
            <h2 id="timer-result">
              {phase === "finished"
                ? t("timer.finished", { minutes: item.minutes })
                : t("timer.stopped", { time: clock(timedSeconds.value) })}
            </h2>
            {phase === "stopped" && timedSeconds.value < SHORTEST_TIMED && (
              <div class="small muted">{t("timer.notKept", { seconds: SHORTEST_TIMED })}</div>
            )}
          </div>
          <a class="button" href={hrefTo("today")}>
            {t("timer.back")}
          </a>
        </section>
      )}

      {(item.note !== "" || item.references.length > 0) && (
        <section class="card stack" aria-label={t("routine.note")}>
          {item.note !== "" && <div class="note">{item.note}</div>}
          <References references={item.references} />
        </section>
      )}

      <p class="small muted" id="timer-today">
        {t("timer.today", { time: clock(today) })}
      </p>
    </div>
  );
}
