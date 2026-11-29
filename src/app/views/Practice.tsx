import * as alphaTab from "@coderline/alphatab";
import { signal, useSignal, useSignalEffect } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import type { Step } from "../../score";
import {
  attempts,
  backingError,
  bars,
  canExport,
  chooseTrack,
  countIn,
  currentStep,
  exportSample,
  heardNote,
  inputError,
  mode,
  outcomes,
  passBpm,
  passDetail,
  passes,
  passNumber,
  passSpeed,
  phase,
  piece,
  pieceError,
  preparingBacking,
  rangeSteps,
  recording,
  retried,
  score,
  scoreTempo,
  setBackingVolume,
  settings,
  startPractice,
  steps,
  stopPractice,
  trackIndex,
  updateSettings,
} from "../engine";
import type { PassRecord } from "../history";
import { say, t } from "../i18n";
import { CHORD_GROUPS, CHORDS } from "../../chords";
import { type ChordCheck, chordCheckId, fingeringText, readChordCheck, readProgression } from "../../exercises";
import { nameOf } from "../library";
import { choice, choose, hrefTo, practise } from "../store";
import { streaks } from "../../lane";
import { type Detail, DETAILS, stepsFor } from "../../plan";
import { ChordDiagram } from "./ChordDiagram";
import { InputChip } from "./InputChip";
import { Lane } from "./Lane";
import { ProgressionCard } from "./Progression";
import { RecordingCard } from "./RecordingCard";
import { SampleExport } from "./SampleExport";

/** What a step asks for, in words: its notes, and where a single one lies. */
function describeStep(step: Step): string {
  return step.position === null
    ? step.label
    : t("piece.position", { note: step.label, string: step.position.string, fret: step.position.fret });
}

const milliseconds = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(value)}`;

/** The score, with the step that is due highlighted and outcomes marked. */
function Sheet() {
  const host = useRef<HTMLDivElement>(null);
  const marks = useRef<HTMLDivElement>(null);
  const highlight = useRef<HTMLDivElement>(null);
  const api = useRef<alphaTab.AlphaTabApi | null>(null);
  /** Whether alphaTab is set up, and how often it has laid the score out. */
  const ready = useSignal(false);
  const rendered = useSignal(0);

  useEffect(() => {
    if (host.current === null) {
      return;
    }
    const created = new alphaTab.AlphaTabApi(host.current, {
      core: { fontDirectory: `${import.meta.env.BASE_URL}font/` },
      player: { enablePlayer: false },
    });
    created.postRenderFinished.on(() => {
      rendered.value++;
    });
    api.current = created;
    ready.value = true;
    return () => {
      api.current = null;
      created.destroy();
    };
  }, []);

  useSignalEffect(() => {
    const shown = score.value;
    const track = trackIndex.value;
    if (ready.value && shown !== null) {
      api.current?.renderScore(shown, [track]);
    }
  });

  useSignalEffect(() => {
    rendered.value;
    const box = highlight.current;
    const step = rangeSteps.value[currentStep.value];
    const bounds = step === undefined ? null : (api.current?.boundsLookup?.findBeat(step.beat) ?? null);
    if (box === null) {
      return;
    }
    box.hidden = bounds === null;
    if (bounds === null) {
      return;
    }
    const beat = bounds.visualBounds;
    const bar = bounds.barBounds.masterBarBounds.visualBounds;
    box.style.left = `${beat.x - 4}px`;
    box.style.width = `${beat.w + 8}px`;
    box.style.top = `${bar.y}px`;
    box.style.height = `${bar.h}px`;
    // The score moves only when what is due leaves the middle of its pane,
    // and then far enough that the lines to come are in view.
    const pane = box.closest(".sheet");
    if (pane !== null) {
      const within = pane.getBoundingClientRect();
      const due = box.getBoundingClientRect();
      if (due.top < within.top + within.height * 0.1 || due.bottom > within.bottom - within.height * 0.3) {
        pane.scrollTo({
          top: pane.scrollTop + due.top - within.top - within.height * 0.2,
          left: due.left < within.left || due.right > within.right ? pane.scrollLeft + due.left - within.left - 24 : pane.scrollLeft,
          behavior: "smooth",
        });
      }
    }
  });

  useSignalEffect(() => {
    rendered.value;
    const layer = marks.current;
    if (layer === null) {
      return;
    }
    layer.replaceChildren();
    outcomes.value.forEach((outcome, i) => {
      const step = rangeSteps.value[i];
      const bounds =
        outcome === null || step === undefined ? null : (api.current?.boundsLookup?.findBeat(step.beat) ?? null);
      if (outcome === null || bounds === null) {
        return;
      }
      const beat = bounds.visualBounds;
      const bar = bounds.barBounds.masterBarBounds.visualBounds;
      const width = Math.max(beat.w, 12) + 6;
      const mark = document.createElement("div");
      mark.className = `mark ${outcome.kind}`;
      mark.style.left = `${beat.x + beat.w / 2 - width / 2}px`;
      mark.style.width = `${width}px`;
      mark.style.top = `${bar.y + bar.h + 2}px`;
      layer.append(mark);
      const text =
        outcome.kind === "miss"
          ? t(outcome.heard ? "outcome.wrong" : "outcome.notPlayed")
          : outcome.kind !== "hit" && outcome.error !== null
            ? milliseconds(Math.round(outcome.error * 1000))
            : "";
      if (text !== "") {
        const label = document.createElement("div");
        label.className = `mark-text ${outcome.kind}`;
        label.textContent = text;
        label.style.left = `${beat.x + beat.w / 2}px`;
        label.style.top = `${bar.y + bar.h + 9}px`;
        layer.append(label);
      }
    });
  });

  return (
    <section class="sheet" aria-label={t("practice.sheet")}>
      <div class="sheet-wrap">
        <div ref={host} />
        <div ref={marks} id="marks" />
        <div ref={highlight} class="highlight" hidden />
      </div>
    </section>
  );
}

/** What plays along, as the screen is set up: the recording, tracks of the score, or nothing. */
function playsAlong() {
  const set = choice.value;
  const placed = recording.value?.placement ?? null;
  const recorded =
    set.mode === "tempo" && set.recording && placed !== null && (recording.value?.stems.some((stem) => stem.on) ?? false);
  const others = (score.value?.tracks.length ?? 0) > 1;
  const backing = set.mode === "tempo" && !recorded && set.backing && others;
  const guide = set.mode === "tempo" && !recorded && set.guide;
  const tracks: "none" | "backing" | "guide" | "backingAndGuide" =
    backing && guide ? "backingAndGuide" : backing ? "backing" : guide ? "guide" : "none";
  return { placed, recorded, others, tracks, any: recorded || backing || guide };
}

/** What is open beside the score: what plays along, the results, or nothing. */
const panel = signal<"none" | "along" | "results">("none");

/** The controls of a session: start and stop, the mode, the speed, the bars and what goes with them. */
function Transport() {
  const set = choice.value;
  const running = phase.value === "countIn" || phase.value === "playing";
  const count = bars.value.length;
  // With the recording playing along, a pass runs at its tempo and no other.
  const playing = playsAlong();
  const { placed, recorded } = playing;
  const bpm = Math.round(((placed !== null && recorded ? placed.bpm : scoreTempo()) * set.speed) / 100);
  const steps = rangeSteps.value.length;
  const done = outcomes.value.filter((outcome) => outcome !== null).length;
  const speedTo = (speed: number) => choose({ speed: Math.max(20, Math.min(200, Math.round(speed))) });
  const barTo = (key: "from" | "to", value: string) => {
    const bar = Math.max(0, Math.min(count - 1, Math.round(Number(value)) - 1));
    if (Number.isFinite(bar)) {
      choose(key === "from" ? { from: bar, to: Math.max(bar, set.to) } : { to: bar, from: Math.min(bar, set.from) });
    }
  };
  const start = () =>
    void startPractice({
      mode: set.mode,
      from: set.from,
      to: set.to,
      speed: set.speed,
      loop: set.loop,
      autoSpeed: set.autoSpeed,
      click: set.click,
      backing: set.backing,
      guide: set.guide,
      recording: recorded,
      detail: set.detail,
    });
  const preparing = preparingBacking.value;

  let progress = "";
  if (preparing) {
    progress = t("practice.preparingBacking");
  } else if (phase.value === "countIn") {
    progress = t("practice.countIn", { beats: countIn.value ?? "" });
  } else if (phase.value === "playing") {
    progress =
      mode.value === "tempo"
        ? t("practice.passProgress", { pass: passNumber.value, step: currentStep.value + 1, steps })
        : `${done} / ${steps}`;
  } else if (phase.value === "finished") {
    progress = t("practice.finished");
  } else if (phase.value === "stopped") {
    progress = t("practice.stopped");
  }

  return (
    <section class="row transport" aria-label={t("practice.settings")}>
      {running ? (
        <button type="button" id="start" class="button primary large" onClick={stopPractice}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
            <rect x="1" y="1" width="12" height="12" rx="2" fill="currentColor" />
          </svg>
          {t("common.stop")}
        </button>
      ) : (
        <button type="button" id="start" class="button primary large" onClick={start} disabled={preparing || (steps === 0 && count === 0)}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
            <path d="M2 1l11 6-11 6z" fill="currentColor" />
          </svg>
          {t(phase.value === "idle" ? "common.start" : "practice.again")}
        </button>
      )}

      <div class="segmented" role="group" aria-label={t("practice.mode")}>
        <button type="button" id="mode-wait" aria-pressed={set.mode === "wait"} disabled={running} onClick={() => choose({ mode: "wait" })}>
          {t("practice.waitMode")}
        </button>
        <button type="button" id="mode-tempo" aria-pressed={set.mode === "tempo"} disabled={running} onClick={() => choose({ mode: "tempo" })}>
          {t("practice.tempoMode")}
        </button>
      </div>

      {set.mode === "tempo" && (
        <div class="row">
          <span class="small muted">{t("practice.speed")}</span>
          <button type="button" class="button square" aria-label={t("practice.slower")} disabled={running} onClick={() => speedTo(set.speed - 5)}>
            −
          </button>
          <div class="speed">
            <label>
              <span class="sr-only">{t("practice.speedPercent")}</span>
              <input
                id="speed"
                type="number"
                min="20"
                max="200"
                step="5"
                value={running ? passSpeed.value : set.speed}
                disabled={running}
                onChange={(event) => speedTo(Number(event.currentTarget.value) || 100)}
              />
              <span class="num" style={{ fontSize: "16px", fontWeight: 700 }}>
                %
              </span>
            </label>
            <div class="num small muted">{running ? passBpm.value : bpm} BPM</div>
          </div>
          <button type="button" class="button square" aria-label={t("practice.faster")} disabled={running} onClick={() => speedTo(set.speed + 5)}>
            +
          </button>
        </div>
      )}

      <div class="row" style={{ gap: "8px" }}>
        <label class="field">
          {t("practice.bars")}
          <input id="bar-from" type="number" min="1" max={count} value={set.from + 1} disabled={running} onChange={(event) => barTo("from", event.currentTarget.value)} />
        </label>
        <label class="field">
          {t("practice.barsTo")}
          <input id="bar-to" type="number" min="1" max={count} value={set.to + 1} disabled={running} onChange={(event) => barTo("to", event.currentTarget.value)} />
        </label>
      </div>

      <label class="field" title={t("practice.detailTitle")}>
        {t("practice.detail")}
        <select
          id="detail"
          value={running && set.mode === "tempo" ? passDetail.value : set.detail}
          disabled={running}
          onChange={(event) => choose({ detail: event.currentTarget.value as Detail })}
        >
          {DETAILS.map((detail) => (
            <option key={detail} value={detail}>
              {t(`practice.detail.${detail}`)}
            </option>
          ))}
        </select>
      </label>

      {set.mode === "tempo" && (
        <div class="row" style={{ gap: "8px" }}>
          <button type="button" id="loop" class="button" aria-pressed={set.loop} disabled={running} onClick={() => choose({ loop: !set.loop })}>
            {t("practice.loop")}
          </button>
          <button
            type="button"
            id="auto-speed"
            class="button"
            title={t("practice.autoSpeedTitle")}
            aria-pressed={set.loop && set.autoSpeed}
            disabled={running || !set.loop}
            onClick={() => choose({ autoSpeed: !set.autoSpeed })}
          >
            {t("practice.autoSpeed")}
          </button>
          <button type="button" id="click" class="button" aria-pressed={set.click} disabled={running} onClick={() => choose({ click: !set.click })}>
            {t("practice.metronome")}
          </button>
          <button
            type="button"
            id="lane-toggle"
            class="button"
            title={t("practice.laneTitle")}
            aria-pressed={settings.value.lane}
            onClick={() => updateSettings({ lane: !settings.value.lane })}
          >
            {t("practice.lane")}
          </button>
        </div>
      )}

      {set.mode === "tempo" && (
        <button
          type="button"
          id="along-toggle"
          class="button"
          aria-pressed={panel.value === "along"}
          onClick={() => {
            panel.value = panel.value === "along" ? "none" : "along";
          }}
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
            <path d="M5 2.2v7.3a2 2 0 1 1-1.2-1.8V1l8-1v7.6a2 2 0 1 1-1.2-1.8V1.5z" fill="currentColor" />
          </svg>
          {t("practice.along")}: {t(playing.recorded ? "recording.title" : playing.tracks === "none" ? "practice.alongNone" : `practice.${playing.tracks}`)}
        </button>
      )}

      <div id="progress" class="muted" role="status" style={{ marginLeft: "auto" }}>
        {progress}
      </div>
    </section>
  );
}

/**
 * Every bar of the piece in a row: which are chosen, how each went in this
 * session, and where the playing is. Dragging across it chooses the bars.
 */
function BarMap() {
  const set = choice.value;
  const count = bars.value.length;
  const running = phase.value === "countIn" || phase.value === "playing";
  const anchor = useSignal<number | null>(null);
  const reach = useSignal<number | null>(null);
  if (count === 0) {
    return null;
  }
  const from = anchor.value === null || reach.value === null ? set.from : Math.min(anchor.value, reach.value);
  const to = anchor.value === null || reach.value === null ? set.to : Math.max(anchor.value, reach.value);
  // How each bar went: in the passes that are over, and in the one that is going.
  const went = new Map<number, [hits: number, steps: number]>();
  const add = (bar: number, hits: number, steps: number) => {
    const sum = went.get(bar) ?? [0, 0];
    went.set(bar, [sum[0] + hits, sum[1] + steps]);
  };
  for (const pass of passes.value) {
    for (const [bar, hits, steps] of pass.bars) {
      add(bar - 1, hits, steps);
    }
  }
  if (running || passes.value.length === 0) {
    outcomes.value.forEach((outcome, i) => {
      const step = rangeSteps.value[i];
      if (outcome !== null && step !== undefined) {
        add(step.bar, outcome.kind === "miss" ? 0 : 1, 1);
      }
    });
  }
  const at = running ? (rangeSteps.value[currentStep.value]?.bar ?? -1) : -1;
  const barAt = (event: PointerEvent) => {
    const box = event.currentTarget as HTMLElement;
    const rect = box.getBoundingClientRect();
    return Math.max(0, Math.min(count - 1, Math.floor(((event.clientX - rect.left) / rect.width) * count)));
  };
  return (
    <div class="row barmap-row">
      <div
        id="barmap"
        class={`barmap ${count > 240 ? "dense" : ""} ${running ? "held" : ""}`}
        role="img"
        aria-label={t("practice.barMap", { from: from + 1, to: to + 1, count })}
        onPointerDown={(event) => {
          if (!running) {
            (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
            anchor.value = barAt(event);
            reach.value = anchor.value;
          }
        }}
        onPointerMove={(event) => {
          if (anchor.value !== null) {
            reach.value = barAt(event);
          }
        }}
        onPointerUp={() => {
          if (anchor.value !== null && reach.value !== null) {
            choose({ from: Math.min(anchor.value, reach.value), to: Math.max(anchor.value, reach.value) });
          }
          anchor.value = null;
          reach.value = null;
        }}
        onPointerCancel={() => {
          anchor.value = null;
          reach.value = null;
        }}
      >
        {bars.value.map((_, bar) => {
          const sum = went.get(bar);
          const share = sum === undefined || sum[1] === 0 ? null : sum[0] / sum[1];
          const how = share === null ? "" : share >= 0.9 ? "good" : share >= 0.8 ? "fair" : "weak";
          return (
            <i
              key={bar}
              class={`${bar >= from && bar <= to ? "in" : ""} ${how} ${bar === at ? "at" : ""}`}
              title={t("practice.bar", { bar: bar + 1 })}
            />
          );
        })}
      </div>
      {(set.from !== 0 || set.to !== count - 1) && (
        <button type="button" id="bars-all" class="button small-button" disabled={running} onClick={() => choose({ from: 0, to: count - 1 })}>
          {t("practice.allBars")}
        </button>
      )}
    </div>
  );
}

/** How the last notes sat against the beat. */
function TimingMeter() {
  const running = phase.value === "countIn" || phase.value === "playing";
  const recent = (running ? outcomes.value : [])
    .filter((outcome) => outcome !== null && outcome.kind !== "miss" && outcome.error !== null)
    .slice(-8);
  return (
    <div class="timing-meter">
      <div class="row spread small muted">
        <span>{t("practice.early")}</span>
        <span>{t("practice.late")}</span>
      </div>
      <div class="timing" role="img" aria-label={t("practice.recentErrors", { count: recent.length })}>
        <div class="zone" />
        <div class="centre" />
        {recent.map((outcome, i) => {
          const ms = Math.max(-150, Math.min(150, (outcome?.error ?? 0) * 1000));
          return (
            <div
              key={i}
              class={`blip ${outcome?.kind === "hit" ? "" : "off"}`}
              style={{ left: `${50 + (ms / 150) * 50}%`, opacity: 0.35 + (0.65 * (i + 1)) / recent.length }}
            />
          );
        })}
      </div>
      <div class="scale">
        <span>−150</span>
        <span>0</span>
        <span>+150 {t("common.ms")}</span>
      </div>
    </div>
  );
}

/**
 * What is due and how it is going. It is there before a session too, with
 * the first note of the bars that are chosen.
 */
function Hud() {
  const set = choice.value;
  const running = phase.value === "countIn" || phase.value === "playing";
  const tempo = (running ? mode.value : set.mode) === "tempo";
  const list = running
    ? rangeSteps.value
    : stepsFor(steps.value, bars.value, set.from, set.to, set.detail).filter((step) => step.bar >= set.from && step.bar <= set.to);
  const index = running ? currentStep.value : 0;
  const step = list[index];
  const next = list[index + 1];
  const wanted = step === undefined ? "—" : describeStep(step);
  const decided = running ? outcomes.value.filter((outcome) => outcome !== null) : [];
  const hits = decided.filter((outcome) => outcome?.kind !== "miss").length;
  const row = streaks(running ? outcomes.value : []);
  return (
    <section class={`hud ${tempo ? "" : "wide"}`} aria-label={t("practice.feedback")}>
      <div>
        <div class="small muted">{t(phase.value === "playing" ? "practice.now" : "practice.ready")}</div>
        <div id="expected-label" class={`now ${wanted.length > 12 ? "long" : ""}`}>
          {wanted}
        </div>
        <div class="small muted next">{next === undefined ? "\u00a0" : t("practice.next", { label: describeStep(next) })}</div>
      </div>
      {tempo ? (
        <>
          <TimingMeter />
          <div>
            <div class="figure">
              {hits} / {decided.length} <small>{t("practice.hits")}</small>
            </div>
            <div id="streak" class="small muted">
              {t("practice.streak", { now: row.now, best: row.best })}
            </div>
          </div>
        </>
      ) : (
        <div>
          <div class="small muted">{t("practice.heard")}</div>
          <div class="figure">{heardNote.value === "" ? "—" : heardNote.value}</div>
          <div class="small muted">
            {t("practice.waitHint")}
            {attempts.value > 1 ? ` ${t("practice.attempts", { count: attempts.value })}` : ""}
          </div>
        </div>
      )}
    </section>
  );
}

/** What plays along with a pass: tracks of the score, or a recording, and how loud. */
function AlongPanel() {
  const set = choice.value;
  const running = phase.value === "countIn" || phase.value === "playing";
  const preparing = preparingBacking.value;
  const { recorded, others, any } = playsAlong();
  return (
    <div class="stack" style={{ gap: "20px" }}>
      <section class="stack" aria-labelledby="along-score">
        <h3 id="along-score">{t("practice.fromScore")}</h3>
        <div class="row" style={{ gap: "8px" }}>
          <button
            type="button"
            id="backing"
            class="button"
            title={t("practice.backingTitle")}
            aria-pressed={set.backing && others && !recorded}
            disabled={running || preparing || !others || recorded}
            onClick={() => choose({ backing: !set.backing })}
          >
            {t("practice.backing")}
          </button>
          <button
            type="button"
            id="guide"
            class="button"
            title={t("practice.guideTitle")}
            aria-pressed={set.guide && !recorded}
            disabled={running || preparing || recorded}
            onClick={() => choose({ guide: !set.guide })}
          >
            {t("practice.guide")}
          </button>
        </div>
        <p class="small muted">{t(others ? "practice.fromScoreNote" : "practice.fromScoreAlone")}</p>
      </section>
      <RecordingCard />
      <label class="row small muted" style={{ gap: "8px" }}>
        {t("practice.backingVolume")}
        <input
          id="backing-volume"
          class="grow"
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={settings.value.backingVolume}
          onInput={(event) => setBackingVolume(Number(event.currentTarget.value))}
        />
      </label>
      {any && (
        <p id="backing-note" class="small muted">
          {t("practice.backingNote")}
        </p>
      )}
    </div>
  );
}

function describePass(pass: PassRecord): string {
  if (pass.bias === null || Math.abs(pass.bias) < 15) {
    return t("practice.noBias");
  }
  return pass.bias < 0
    ? t("practice.biasEarly", { ms: -pass.bias })
    : t("practice.biasLate", { ms: pass.bias });
}

function TempoResults() {
  const all = passes.value;
  const last = all[all.length - 1];
  if (last === undefined) {
    return <p class="muted">{t("practice.noPass")}</p>;
  }
  const first = all[0];
  const errors = all.flatMap((pass) => pass.errors);
  // Counts by how far from the beat, in steps of 25 ms from −150 to +150.
  const bins = Array.from({ length: 12 }, () => 0);
  for (const error of errors) {
    bins[Math.max(0, Math.min(11, Math.floor((error + 150) / 25)))]++;
  }
  const tallest = Math.max(1, ...bins);
  const perBar = new Map<number, [number, number]>();
  for (const pass of all) {
    for (const [bar, hits, steps] of pass.bars) {
      const entry = perBar.get(bar) ?? [0, 0];
      perBar.set(bar, [entry[0] + hits, entry[1] + steps]);
    }
  }
  return (
    <>
      <h2 id="summary">
        {all.length > 1 && last.speed !== first.speed
          ? t("practice.spedUp", { from: first.speed, to: last.speed })
          : t("practice.speedReached", { speed: last.speed, bpm: last.bpm })}
      </h2>
      <div class="card stats">
        <div>
          <div class="small muted">{t("practice.lastPassHits")}</div>
          <div class="figure">
            {last.hits} / {last.steps}
          </div>
        </div>
        <div>
          <div class="small muted">{t("practice.meanError")}</div>
          <div class="figure">
            {last.meanError ?? "—"} <small>{t("common.ms")}</small>
          </div>
        </div>
        <div>
          <div class="small muted">{t("practice.tendency")}</div>
          <div style={{ fontSize: "18px", fontWeight: 700, lineHeight: 2 }}>{describePass(last)}</div>
        </div>
        {last.streak !== undefined && (
          <div>
            <div class="small muted">{t("practice.longestStreak")}</div>
            <div id="longest-streak" class="figure">
              {last.streak}
            </div>
          </div>
        )}
      </div>
      <div class="cards">
        <div class="card stack">
          <h2>{t("practice.everyPass")}</h2>
          <ol id="passes" class="plain stack" style={{ gap: "10px" }}>
            {all.map((pass, i) => (
              <li key={i} class="pass-line">
                <span class="num" style={{ flex: "0 0 52px", fontWeight: 700 }}>
                  {pass.speed}%
                </span>
                <div class="bar" aria-hidden="true">
                  <div class={pass.hits / pass.steps >= 0.9 ? "" : "short"} style={{ width: `${(pass.hits / pass.steps) * 100}%` }} />
                </div>
                <span class="num" style={{ flex: "0 0 64px", textAlign: "right" }}>
                  {pass.hits} / {pass.steps}
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div class="card stack">
          <h2>{t("practice.distribution")}</h2>
          <div class="bins" role="img" aria-label={t("practice.distributionLabel", { count: errors.length })}>
            {bins.map((count, i) => (
              <div key={i} class={i >= 4 && i <= 7 ? "on-time" : ""} style={{ height: `${(count / tallest) * 100}%` }} />
            ))}
          </div>
          <div class="scale">
            <span>−150</span>
            <span>0</span>
            <span>{t("practice.axisEnd")}</span>
          </div>
        </div>
      </div>
      <div class="card stack">
        <h2>{t("practice.everyBar")}</h2>
        <div class="row" style={{ alignItems: "stretch" }}>
          {[...perBar].map(([bar, [hits, steps]]) => (
            <div key={bar} class={`bar-card ${hits / steps < 0.8 ? "weak" : ""}`}>
              <div class="row spread">
                <b>{t("practice.bar", { bar })}</b>
                <span class="num">
                  {hits} / {steps}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function Results() {
  const tempo = mode.value === "tempo";
  const done = outcomes.value.filter((outcome) => outcome !== null).length;
  return (
    <section class="stack" aria-label={t("practice.results")} style={{ gap: "20px" }}>
      {tempo ? (
        <TempoResults />
      ) : (
        <h2 id="summary">
          {phase.value === "finished"
            ? t("practice.waitDone", { done, retried: retried.value })
            : t("practice.waitStopped", { done, steps: rangeSteps.value.length })}
        </h2>
      )}
      {canExport.value && <SampleExport onExport={exportSample} />}
    </section>
  );
}

/**
 * The chord that is checked, as a diagram, with what to do, and the ways to
 * change to another chord or to another fingering of this one.
 */
function CheckCard({ check }: { check: ChordCheck }) {
  const busy = phase.value === "countIn" || phase.value === "playing";
  const open = (id: string) => practise(id, { mode: choice.value.mode });
  // The fingerings the chord is listed with, and the one that is open if it
  // is none of them.
  const listed = [check.chord.frets, ...(check.chord.also ?? [])].map(fingeringText);
  const shown = fingeringText(check.frets);
  const fingerings = listed.includes(shown) ? listed : [...listed, shown];
  return (
    <section class="card row chord-check" aria-label={check.chord.name}>
      <ChordDiagram chord={{ ...check.chord, frets: check.frets }} />
      <div class="grow stack" style={{ gap: "12px", flexBasis: "240px" }}>
        <p>{t("check.how")}</p>
        <div class="row">
          <label class="field">
            {t("check.chord")}
            <select
              id="check-switch"
              value={check.chord.name}
              disabled={busy}
              onChange={(event) => open(chordCheckId(event.currentTarget.value))}
            >
              {CHORD_GROUPS.map((group) => (
                <optgroup key={group} label={t(`chords.${group}`)}>
                  {CHORDS.filter((one) => one.group === group).map((one) => (
                    <option key={one.name} value={one.name}>
                      {one.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {fingerings.length > 1 && (
            <div class="row" style={{ gap: "8px" }}>
              <span class="small muted">{t("check.fingering")}</span>
              <div class="segmented" role="group" aria-label={t("check.fingering")}>
                {fingerings.map((frets, i) => (
                  <button
                    key={frets}
                    type="button"
                    class="num"
                    id={`check-fingering-${frets}`}
                    aria-pressed={frets === shown}
                    disabled={busy}
                    onClick={() => open(`${chordCheckId(check.chord.name)}${i === 0 ? "" : `:${frets}`}`)}
                  >
                    {frets}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function Practice() {
  const opened = piece.value;
  const tracks = score.value?.tracks ?? [];
  const tempo = choice.value.mode === "tempo";
  const check = opened === null ? undefined : readChordCheck(opened.id);
  const progression = opened === null ? undefined : readProgression(opened.id);
  const shelf = opened?.kind === "file" ? "library.mine" : opened?.kind === "chord" ? "library.drills" : "library.basics";

  // The results open when a session is over, and make room when the next begins.
  useSignalEffect(() => {
    const now = phase.value;
    if (now === "finished" || now === "stopped") {
      panel.value = "results";
    } else if (panel.peek() === "results") {
      panel.value = "none";
    }
  });
  // What plays along is a matter of tempo mode alone.
  useSignalEffect(() => {
    if (choice.value.mode !== "tempo" && panel.peek() === "along") {
      panel.value = "none";
    }
  });
  const over = phase.value === "finished" || phase.value === "stopped";
  const open = panel.value === "results" && !over ? "none" : panel.value;

  return (
    <div class="column practice">
      <header class="row practice-head">
        <div class="grow">
          <div class="small muted">
            <a class="muted" href={hrefTo("library")}>
              {t("nav.library")}
            </a>{" "}
            / {t(shelf)}
          </div>
          <h1 id="piece-title">{opened === null ? t("practice.loading") : nameOf(opened.id, opened.name)}</h1>
        </div>
        {tracks.length > 1 && (
          <label class="field">
            {t("practice.track")}
            <select value={trackIndex.value} onChange={(event) => chooseTrack(Number(event.currentTarget.value))}>
              {tracks.map((track, i) => (
                <option key={i} value={i}>
                  {track.name || t("practice.trackNumber", { number: i + 1 })}
                </option>
              ))}
            </select>
          </label>
        )}
        <InputChip />
      </header>
      {inputError.value !== null && <div class="message" role="alert">{say(inputError.value)}</div>}
      {pieceError.value !== null && <div class="message" role="alert">{say(pieceError.value)}</div>}
      {backingError.value !== null && <div class="message" role="alert">{say(backingError.value)}</div>}
      {check !== undefined && <CheckCard check={check} />}
      {progression !== undefined && <ProgressionCard progression={progression} />}

      <div class="card console">
        <Transport />
        <BarMap />
        <div class={`stage ${tempo && settings.value.lane ? "" : "bare"}`}>
          {opened !== null && tempo && settings.value.lane && <Lane />}
          <Hud />
        </div>
      </div>

      <div class={`card desk ${open === "none" ? "" : "split"}`}>
        <Sheet />
        {open !== "none" && (
          <aside class="panel" aria-labelledby="panel-title">
            <div class="row spread">
              <h2 id="panel-title">{t(open === "along" ? "practice.along" : "practice.results")}</h2>
              <button
                type="button"
                id="panel-close"
                class="button square"
                aria-label={t("practice.closePanel")}
                onClick={() => {
                  panel.value = "none";
                }}
              >
                ×
              </button>
            </div>
            {open === "along" ? <AlongPanel /> : <Results />}
          </aside>
        )}
      </div>
    </div>
  );
}
