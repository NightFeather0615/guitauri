import { type Chord, CHORDS, findChord } from "../../chords";
import {
  canExport,
  changesCount,
  changesDue,
  changesLeft,
  changesPhase,
  changesRun,
  changesShare,
  exportSample,
  history,
  inputError,
  startChanges,
  stopChanges,
} from "../engine";
import { changesRate, changesRuns, changesSource } from "../history";
import { say, t } from "../i18n";
import { changesChoice, chooseChanges, hrefTo } from "../store";
import { InputChip } from "./InputChip";
import { SampleExport } from "./SampleExport";

/** How long changes can be counted for, in seconds. */
const DURATIONS = [30, 60, 120];

/** Runs shown in the chart of earlier attempts. */
const RUNS_SHOWN = 10;

/** Frets drawn in a chord diagram, from the nut. */
const FRETS_DRAWN = 4;

/** A chord as a diagram of the fretboard: strings upright, the nut on top. */
function ChordDiagram({ chord }: { chord: Chord }) {
  const left = 14;
  const top = 22;
  const gap = 16;
  const fret = 20;
  const width = left * 2 + gap * 5;
  const height = top + fret * FRETS_DRAWN + 8;
  const frets = chord.frets.map((one) => (one === null ? t("changes.muted") : String(one))).join(", ");
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={t("changes.diagram", { chord: chord.name, frets })}
      fill="none"
      stroke="currentColor"
    >
      <line x1={left} y1={top} x2={left + gap * 5} y2={top} stroke-width="4" />
      {Array.from({ length: FRETS_DRAWN }, (_, i) => (
        <line key={`f${i}`} x1={left} y1={top + fret * (i + 1)} x2={left + gap * 5} y2={top + fret * (i + 1)} stroke-width="1" />
      ))}
      {chord.frets.map((_, i) => (
        <line key={`s${i}`} x1={left + gap * i} y1={top} x2={left + gap * i} y2={top + fret * FRETS_DRAWN} stroke-width="1" />
      ))}
      {chord.frets.map((one, i) => {
        const x = left + gap * i;
        if (one === null) {
          return <path key={i} d={`M${x - 4} 6l8 8M${x + 4} 6l-8 8`} stroke-width="1.5" />;
        }
        if (one === 0) {
          return <circle key={i} cx={x} cy="10" r="4" stroke-width="1.5" />;
        }
        return <circle key={i} cx={x} cy={top + fret * (one - 0.5)} r="6" fill="currentColor" stroke="none" />;
      })}
    </svg>
  );
}

function ChordPicker({
  id,
  label,
  picked,
  taken,
  disabled,
  onPick,
}: {
  id: string;
  label: string;
  picked: string;
  /** The chord picked for the other place, which cannot be picked here. */
  taken: string;
  disabled: boolean;
  onPick: (name: string) => void;
}) {
  return (
    <div class="stack" style={{ gap: "8px" }}>
      <div class="small muted" id={`${id}-label`}>
        {label}
      </div>
      <div class="chord-picker" role="group" aria-labelledby={`${id}-label`}>
        {CHORDS.map((chord) => (
          <button
            key={chord.name}
            type="button"
            id={`${id}-${chord.name}`}
            aria-pressed={picked === chord.name}
            disabled={disabled || taken === chord.name}
            onClick={() => onPick(chord.name)}
          >
            {chord.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The two chords side by side, the one that is due marked, and the count. */
function Stage({ chords, running }: { chords: [string, string]; running: boolean }) {
  const phase = changesPhase.value;
  const due = changesDue.value;
  const tile = (index: 0 | 1) => {
    const chord = findChord(chords[index]);
    const isDue = phase === "counting" && (due === null || due === index);
    return (
      <div class={`chord-tile ${isDue ? "due" : ""}`}>
        <div class="name">{chords[index]}</div>
        {chord !== undefined && <ChordDiagram chord={chord} />}
      </div>
    );
  };
  let status = "";
  if (phase === "ready") {
    status = `${t("changes.getReady")} ${changesLeft.value}`;
  } else if (phase === "counting") {
    status = due === null ? t("changes.either") : t("changes.strum", { chord: chords[due] });
  }
  return (
    <section class="card changes-stage" aria-label={t("changes.stage")}>
      {tile(0)}
      <div class="changes-count">
        <div class="small muted" id="changes-status" role="status">
          {status}
        </div>
        <div class="big" id="changes-count">
          {changesCount.value}
        </div>
        <div class="small muted">{t("changes.count")}</div>
        {running && (
          <>
            <div class="meter" style={{ width: "100%" }} aria-hidden="true">
              <div style={{ width: `${(changesShare.value * 100).toFixed(1)}%` }} />
            </div>
            <div class="num small muted" id="changes-left">
              {phase === "counting" ? t("changes.left", { seconds: changesLeft.value }) : ""}
            </div>
          </>
        )}
      </div>
      {tile(1)}
    </section>
  );
}

/** How the run went, against the runs with the same two chords before it. */
function Results({ chords }: { chords: [string, string] }) {
  const runs = changesRuns(history.value, changesSource(chords));
  const finished = changesPhase.value === "finished";
  const last = runs[runs.length - 1];
  const earlier = finished ? runs.slice(0, -1) : runs;
  const earlierBest = earlier.length === 0 ? null : Math.max(...earlier.map(changesRate));
  const shown = runs.slice(-RUNS_SHOWN);
  const rates = shown.map(changesRate);
  const tallest = Math.max(1, ...rates);
  const best = Math.max(0, ...runs.map(changesRate));
  let verdict = "";
  if (finished && last !== undefined) {
    const rate = changesRate(last);
    verdict =
      earlierBest === null
        ? t("changes.firstTry")
        : rate > earlierBest
          ? t("changes.newBest")
          : t("changes.best", { rate: earlierBest });
  }
  return (
    <section class="stack" aria-label={t("practice.results")} style={{ gap: "20px" }}>
      <h2 id="changes-result">
        {finished && last !== undefined
          ? t("changes.result", { count: last.count, seconds: last.planned })
          : t("changes.stopped", { count: changesCount.value })}
      </h2>
      {finished && last !== undefined && (
        <div class="card stats">
          <div>
            <div class="small muted">{chords.join(" ↔ ")}</div>
            <div class="figure">{t("changes.rate", { rate: changesRate(last) })}</div>
          </div>
          <div>
            <div style={{ fontSize: "18px", fontWeight: 700, lineHeight: 2 }} id="changes-verdict">
              {verdict}
            </div>
          </div>
        </div>
      )}
      {shown.length > 1 && (
        <div class="card stack">
          <h2>{t("changes.history")}</h2>
          <div
            class="runs"
            role="img"
            aria-label={t("changes.historyLabel", { count: shown.length, rates: rates.join(", ") })}
          >
            {shown.map((run, i) => (
              <div key={run.startedAt}>
                {rates[i]}
                <div
                  class={`bar ${finished && i === shown.length - 1 ? "latest" : rates[i] === best ? "best" : ""}`}
                  style={{ height: `${(rates[i] / tallest) * 100}%` }}
                />
              </div>
            ))}
          </div>
        </div>
      )}
      {canExport.value && <SampleExport onExport={exportSample} />}
    </section>
  );
}

export function Changes() {
  const set = changesChoice.value;
  const phase = changesPhase.value;
  const running = phase === "ready" || phase === "counting";
  const over = phase === "finished" || phase === "stopped";
  // While a run is going or its result is shown, the stage is that run's.
  const chords = (running || over ? changesRun.value?.chords : undefined) ?? set.chords;
  const start = () => void startChanges({ chords: set.chords, seconds: set.seconds, strict: set.strict });
  return (
    <div class="column">
      <header class="row">
        <div class="grow">
          <div class="small muted">
            <a class="muted" href={hrefTo("library")}>
              {t("nav.library")}
            </a>{" "}
            / {t("changes.crumb")}
          </div>
          <h1>{t("changes.title")}</h1>
        </div>
        <InputChip />
      </header>
      {inputError.value !== null && <div class="message" role="alert">{say(inputError.value)}</div>}

      <section class="card stack" aria-label={t("changes.setup")} style={{ gap: "16px" }}>
        <ChordPicker
          id="first"
          label={t("changes.first")}
          picked={set.chords[0]}
          taken={set.chords[1]}
          disabled={running}
          onPick={(name) => chooseChanges({ chords: [name, set.chords[1]] })}
        />
        <ChordPicker
          id="second"
          label={t("changes.second")}
          picked={set.chords[1]}
          taken={set.chords[0]}
          disabled={running}
          onPick={(name) => chooseChanges({ chords: [set.chords[0], name] })}
        />
        <div class="row toolbar">
          {running ? (
            <button type="button" id="changes-start" class="button primary large" onClick={stopChanges}>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
                <rect x="1" y="1" width="12" height="12" rx="2" fill="currentColor" />
              </svg>
              {t("common.stop")}
            </button>
          ) : (
            <button type="button" id="changes-start" class="button primary large" onClick={start}>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
                <path d="M2 1l11 6-11 6z" fill="currentColor" />
              </svg>
              {t(over ? "practice.again" : "common.start")}
            </button>
          )}
          <div class="row" style={{ gap: "8px" }}>
            <span class="small muted">{t("changes.duration")}</span>
            <div class="segmented" role="group" aria-label={t("changes.duration")}>
              {DURATIONS.map((seconds) => (
                <button
                  key={seconds}
                  type="button"
                  id={`changes-time-${seconds}`}
                  aria-pressed={set.seconds === seconds}
                  disabled={running}
                  onClick={() => chooseChanges({ seconds })}
                >
                  {t("changes.seconds", { seconds })}
                </button>
              ))}
            </div>
          </div>
          <div class="row" style={{ gap: "8px" }}>
            <span class="small muted">{t("changes.judging")}</span>
            <div class="segmented" role="group" aria-label={t("changes.judging")}>
              <button type="button" id="changes-loose" aria-pressed={!set.strict} disabled={running} onClick={() => chooseChanges({ strict: false })}>
                {t("common.loose")}
              </button>
              <button type="button" id="changes-strict" aria-pressed={set.strict} disabled={running} onClick={() => chooseChanges({ strict: true })}>
                {t("common.strict")}
              </button>
            </div>
          </div>
        </div>
        <p class="small muted">{t(set.strict ? "changes.strictNote" : "changes.looseNote")}</p>
      </section>

      <Stage chords={chords} running={running} />
      {over && <Results chords={chords} />}
    </div>
  );
}
