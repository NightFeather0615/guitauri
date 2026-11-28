import { patternText, readPattern, type Stroke } from "../../dsp/strum";
import {
  canExport,
  exportSample,
  history,
  inputError,
  startStrum,
  stopStrum,
  strumCount,
  strumMarks,
  strumPhase,
  strumPlace,
  strumRun,
  strumShare,
} from "../engine";
import { bestStrum, strumRuns, strumSource, strumWentWell } from "../history";
import { say, t } from "../i18n";
import { MAX_BEATS, STRUM_BARS, STRUM_BPM } from "../routine";
import { chooseStrum, hrefTo, strumChoice } from "../store";
import { InputChip } from "./InputChip";
import { SampleExport } from "./SampleExport";

/** What a stroke turns into when its place is pressed. */
const NEXT: Record<Stroke, Stroke> = { "-": "D", D: "U", U: "X", X: "-" };

/** How each stroke is drawn. */
const SIGNS: Record<Stroke, string> = { D: "↓", U: "↑", X: "✕", "-": "·" };

/** What the places of a beat are counted as, by how many there are. */
const COUNTS: Record<number, string[]> = { 1: [""], 2: ["", "&"], 3: ["", "&", "a"], 4: ["", "e", "&", "a"] };

/** Runs shown in the list of earlier ones. */
const RUNS_SHOWN = 8;

function clamp(value: string, least: number, most: number, otherwise: number): number {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && value.trim() !== "" ? Math.max(least, Math.min(most, number)) : otherwise;
}

/** What a place is counted as: the number of its beat, or the syllable between two. */
function countOf(place: number, perBeat: number): string {
  const within = place % perBeat;
  return within === 0 ? String(Math.floor(place / perBeat) + 1) : (COUNTS[perBeat]?.[within] ?? "");
}

function strokeName(stroke: Stroke): string {
  return t(stroke === "D" ? "strum.down" : stroke === "U" ? "strum.up" : stroke === "X" ? "strum.muted" : "strum.none");
}

/**
 * The pattern as a row of places. Outside a run each can be pressed to
 * change its stroke; during one the place that is due is marked, and each
 * place shows how its latest stroke went, as long as `marked` says that the
 * marks are of this pattern.
 */
function Places({ strokes, beats, running, marked }: { strokes: Stroke[]; beats: number; running: boolean; marked: boolean }) {
  const perBeat = strokes.length / beats;
  const due = strumPlace.value;
  const marks = strumMarks.value;
  return (
    <div class="strokes" role="group" aria-label={t("strum.pattern")}>
      {strokes.map((stroke, place) => {
        const mark = marked ? (marks[place] ?? null) : null;
        const state = `${running && due === place ? "due" : ""} ${mark === true ? "hit" : mark === false ? "miss" : ""}`;
        return (
          <button
            key={place}
            type="button"
            id={`stroke-${place}`}
            class={`stroke ${state} ${place % perBeat === 0 ? "beat" : ""}`}
            disabled={running}
            aria-label={t("strum.place", { count: countOf(place, perBeat) || String(place + 1), stroke: strokeName(stroke) })}
            onClick={() => {
              const next = [...strokes];
              next[place] = NEXT[stroke];
              // A pattern without a strum is none.
              if (next.some((one) => one !== "-")) {
                chooseStrum({ pattern: next.join("") });
              }
            }}
          >
            <span class="sign" aria-hidden="true">
              {SIGNS[stroke]}
            </span>
            <span class="small num" aria-hidden="true">
              {countOf(place, perBeat)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** How the run went, against the runs of the same pattern before it. */
function Results({ pattern, beats }: { pattern: string; beats: number }) {
  const source = strumSource(pattern, beats);
  const runs = strumRuns(history.value, source);
  const finished = strumPhase.value === "finished";
  const last = runs[runs.length - 1];
  const count = strumCount.value;
  const best = bestStrum(history.value, source);
  return (
    <section class="stack" aria-label={t("practice.results")} style={{ gap: "20px" }}>
      <h2 id="strum-result">
        {finished
          ? t("strum.result", count)
          : t("strum.stopped", count)}
      </h2>
      {finished && last !== undefined && (
        <div class="card stats">
          <div>
            <div class="small muted">{t("strum.atTempo", { bpm: last.bpm })}</div>
            <div class="figure" id="strum-share">
              {last.strokes === 0 ? "—" : `${Math.round((last.hits / last.strokes) * 100)}%`}
            </div>
          </div>
          <div class="stack" style={{ gap: "4px" }}>
            <div style={{ fontSize: "18px", fontWeight: 700 }} id="strum-verdict">
              {t(strumWentWell(last) ? "strum.wentWell" : "strum.notYet")}
            </div>
            {last.bias !== null && (
              <div class="small muted" id="strum-bias">
                {Math.abs(last.bias) < 15
                  ? t("strum.onBeat")
                  : t(last.bias > 0 ? "strum.late" : "strum.early", { ms: Math.abs(last.bias) })}
              </div>
            )}
            {best !== null && <div class="small muted">{t("strum.best", { bpm: best })}</div>}
          </div>
        </div>
      )}
      {runs.length > 1 && (
        <div class="card stack">
          <h2>{t("changes.history")}</h2>
          <ul class="plain stack" style={{ gap: "6px" }}>
            {runs
              .slice(-RUNS_SHOWN)
              .reverse()
              .map((run) => (
                <li key={run.startedAt} class="row small">
                  <span class="num" style={{ flexBasis: "90px" }}>
                    {t("strum.atTempo", { bpm: run.bpm })}
                  </span>
                  <span class={`num grow ${strumWentWell(run) ? "good" : "muted"}`}>
                    {t("strum.result", { hits: run.hits, strokes: run.strokes, extras: run.extras })}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      )}
      {canExport.value && <SampleExport onExport={exportSample} />}
    </section>
  );
}

export function Strum() {
  const set = strumChoice.value;
  const phase = strumPhase.value;
  const running = phase === "ready" || phase === "strumming";
  const over = phase === "finished" || phase === "stopped";
  // While a run is going the pattern is that run's. Afterwards it is the
  // one that is set, which can be changed again at once; the result below
  // stays that of the run.
  const run = strumRun.value;
  const shown = (running ? run : null) ?? set;
  const ran = over && run !== null ? run : null;
  /** Whether the marks of the last run are of the pattern that is shown. */
  const marked = running || (ran !== null && ran.pattern === shown.pattern && ran.beats === shown.beats);
  const read = readPattern(shown.pattern, shown.beats) ?? readPattern("D-DU-UDU", 4);
  const strokes = read?.strokes ?? [];
  const beats = read?.beats ?? 4;
  const perBeat = strokes.length / beats;
  /** The pattern cut or filled up to another number of places, a strum down on what is new of a beat. */
  const resize = (nextBeats: number, nextPer: number) => {
    const next = Array.from({ length: nextBeats * nextPer }, (_, place): Stroke => {
      const beat = Math.floor(place / nextPer);
      const within = place % nextPer;
      // The place of the old pattern that lay where this one does, if any did.
      const old = beat < beats && (within * perBeat) % nextPer === 0 ? strokes[beat * perBeat + (within * perBeat) / nextPer] : undefined;
      return old ?? (within === 0 ? "D" : "-");
    });
    const made = readPattern(next.join(""), nextBeats);
    if (made !== undefined) {
      chooseStrum({ pattern: patternText(made), beats: nextBeats });
    }
  };
  const start = () => void startStrum({ pattern: set.pattern, beats: set.beats, bpm: set.bpm, bars: set.bars });
  const left = strumPlace.value;
  const count = strumCount.value;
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
          <h1>{t("strum.title")}</h1>
        </div>
        <InputChip />
      </header>
      {inputError.value !== null && <div class="message" role="alert">{say(inputError.value)}</div>}

      <section class="card stack" aria-label={t("changes.setup")} style={{ gap: "16px" }}>
        <Places strokes={strokes} beats={beats} running={running} marked={marked} />
        {running ? (
          <div class="row">
            <div class="meter grow" aria-hidden="true">
              <div style={{ width: `${(strumShare.value * 100).toFixed(1)}%` }} />
            </div>
            <div class="num small muted" id="strum-status" role="status">
              {left !== null && left < 0
                ? `${t("changes.getReady")} ${-left}`
                : t("strum.counting", count)}
            </div>
          </div>
        ) : (
          <p class="small muted">{t("strum.how")}</p>
        )}
        <div class="row toolbar">
          {running ? (
            <button type="button" id="strum-start" class="button primary large" onClick={stopStrum}>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
                <rect x="1" y="1" width="12" height="12" rx="2" fill="currentColor" />
              </svg>
              {t("common.stop")}
            </button>
          ) : (
            <button type="button" id="strum-start" class="button primary large" onClick={start}>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
                <path d="M2 1l11 6-11 6z" fill="currentColor" />
              </svg>
              {t(over ? "practice.again" : "common.start")}
            </button>
          )}
          <label class="field">
            {t("setup.bpm")}
            <input
              id="strum-bpm"
              type="number"
              min={STRUM_BPM.least}
              max={STRUM_BPM.most}
              step="5"
              value={set.bpm}
              disabled={running}
              onChange={(event) => chooseStrum({ bpm: clamp(event.currentTarget.value, STRUM_BPM.least, STRUM_BPM.most, set.bpm) })}
            />
          </label>
          <label class="field">
            {t("strum.bars")}
            <input
              id="strum-bars"
              type="number"
              min={STRUM_BARS.least}
              max={STRUM_BARS.most}
              value={set.bars}
              disabled={running}
              onChange={(event) => chooseStrum({ bars: clamp(event.currentTarget.value, STRUM_BARS.least, STRUM_BARS.most, set.bars) })}
            />
          </label>
          <label class="field">
            {t("setup.beatsPerBar")}
            <input
              id="strum-beats"
              type="number"
              min="1"
              max={MAX_BEATS}
              value={beats}
              disabled={running}
              onChange={(event) => resize(clamp(event.currentTarget.value, 1, MAX_BEATS, beats), perBeat)}
            />
          </label>
          <div class="row" style={{ gap: "8px" }}>
            <span class="small muted">{t("strum.perBeat")}</span>
            <div class="segmented" role="group" aria-label={t("strum.perBeat")}>
              {[1, 2, 3, 4].map((per) => (
                <button
                  key={per}
                  type="button"
                  class="num"
                  id={`strum-per-${per}`}
                  aria-pressed={perBeat === per}
                  disabled={running}
                  onClick={() => resize(beats, per)}
                >
                  {per}
                </button>
              ))}
            </div>
          </div>
        </div>
        <p class="small muted">{t("strum.judged")}</p>
      </section>

      {ran !== null && <Results pattern={ran.pattern} beats={ran.beats} />}
    </div>
  );
}
