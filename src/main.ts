import * as alphaTab from "@coderline/alphatab";
import {
  type Capture,
  type ChannelChoice,
  encodeWav,
  listInputs,
  startCapture,
} from "./audio";
import { Analyzer, type Frame } from "./dsp/analyzer";
import { oddHarmonicShare } from "./dsp/chroma";
import { centsOff, midiToName, PITCH_CLASS_NAMES } from "./dsp/notes";
import { type StepResult, WaitModeSession } from "./dsp/session";
import { type TimedResult, TempoSession } from "./dsp/tempo";
import { STANDARD_TUNING, Tuner } from "./dsp/tuner";
import {
  type CompiledTarget,
  chordEvidence,
  compileTarget,
  DEFAULT_VERIFIER_OPTIONS,
  type VerifierOptions,
} from "./dsp/verifier";
import { EXERCISES } from "./exercises";
import { measureLatency, Metronome, playClick } from "./metronome";
import {
  DEFAULT_SPEED_RULE,
  nextSpeed,
  type PassPlan,
  type PassSummary,
  planPass,
  summarize,
} from "./plan";
import { type BarInfo, barsOf, extractSteps, type Step } from "./score";
import { type AvailableUpdate, appVersion, findUpdate, isDesktopApp } from "./update";
import "./style.css";

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (element === null) {
    throw new Error(`Missing element #${id}`);
  }
  return element as T;
}

const ui = {
  device: byId<HTMLSelectElement>("device"),
  listen: byId<HTMLButtonElement>("listen"),
  status: byId("status"),
  pitch: byId("pitch"),
  pitchDetail: byId("pitch-detail"),
  level: byId("level"),
  levelText: byId("level-text"),
  onset: byId("onset"),
  flux: byId("flux"),
  chroma: byId("chroma"),
  tunerStrings: byId("tuner-strings"),
  tunerNeedle: byId("tuner-needle"),
  tunerText: byId("tuner-text"),
  metroBpm: byId<HTMLInputElement>("metro-bpm"),
  metroBeats: byId<HTMLInputElement>("metro-beats"),
  metroToggle: byId<HTMLButtonElement>("metro-toggle"),
  metroLamp: byId("metro-lamp"),
  metroBeat: byId("metro-beat"),
  exercise: byId<HTMLSelectElement>("exercise"),
  file: byId<HTMLInputElement>("file"),
  trackLabel: byId("track-label"),
  track: byId<HTMLSelectElement>("track"),
  mode: byId<HTMLSelectElement>("mode"),
  barFrom: byId<HTMLInputElement>("bar-from"),
  barTo: byId<HTMLInputElement>("bar-to"),
  tempoControls: byId("tempo-controls"),
  speed: byId<HTMLInputElement>("speed"),
  bpmText: byId("bpm-text"),
  tolerance: byId<HTMLInputElement>("tolerance"),
  click: byId<HTMLInputElement>("click"),
  loop: byId<HTMLInputElement>("loop"),
  autoSpeed: byId<HTMLInputElement>("auto-speed"),
  latency: byId<HTMLInputElement>("latency"),
  calibrate: byId<HTMLButtonElement>("calibrate"),
  calibrateText: byId("calibrate-text"),
  note: byId<HTMLInputElement>("note"),
  start: byId<HTMLButtonElement>("start"),
  reset: byId<HTMLButtonElement>("reset"),
  stop: byId<HTMLButtonElement>("stop"),
  progress: byId("progress"),
  expected: byId("expected"),
  expectedLabel: byId("expected-label"),
  evidence: byId("evidence"),
  score: byId("score"),
  marks: byId("marks"),
  highlight: byId("highlight"),
  passes: byId("passes"),
  resultsHead: byId("results-head"),
  summary: byId("summary"),
  export: byId<HTMLButtonElement>("export"),
  copy: byId<HTMLButtonElement>("copy"),
  results: byId("results"),
  settings: byId("settings"),
  version: byId("version"),
  update: byId<HTMLButtonElement>("update"),
  updateText: byId("update-text"),
};

/** Shared with the running session, so slider changes apply at once. */
const options: VerifierOptions = { ...DEFAULT_VERIFIER_OPTIONS };

let capture: Capture | null = null;
let analyzer: Analyzer | null = null;
let lastFrame: Frame | null = null;
let lastOnsetAt = -Infinity;
let lastClipAt = -Infinity;
let channelChoice: ChannelChoice | null = null;

/**
 * What to add to the time of a frame to get the time on the clock of the
 * audio context at which the frame ended. Null until the first block.
 */
let clockOffset: number | null = null;

/** Samples at or beyond this level count as clipped. */
const CLIP_LEVEL = 0.985;
const tuner = new Tuner();

/** The audio of one practice session, recorded from the moment it starts. */
interface Take {
  blocks: Float32Array[];
  sampleRate: number;
  device: string;
  startedAt: Date;
  /** Analyzer time at which the recording begins; set by the first block. */
  start: number | null;
  /** Times of all attacks, in seconds from the start of the recording. */
  onsets: number[];
  /** Whether recording stopped early because the take grew too long. */
  truncated: boolean;
}

/** Longest take that is kept, in seconds. */
const MAX_TAKE_SECONDS = 600;

let take: Take | null = null;

/**
 * Whether the session and its take are still being fed. Stopping the
 * microphone ends that, because a new capture starts its clock from zero.
 */
let running = false;

/** Smoothed input level and its minimum so far: the room without playing. */
let smoothedDb: number | null = null;
let framesHeard = 0;
let noiseFloorDb: number | null = null;

const VIA_LABELS = {
  pitch: "音高",
  spectrum: "頻譜",
  legato: "無起音",
  chord: "和弦",
} as const;

let score: alphaTab.model.Score | null = null;
let sourceName = "";
/** Every step of the chosen track, and the bars of the score. */
let steps: Step[] = [];
let bars: BarInfo[] = [];
/** The steps of the session in wait mode: those in the chosen bars. */
let played: Step[] = [];
let session: WaitModeSession | null = null;
let currentTarget: CompiledTarget | null = null;
/** The step the score shows as the current one. */
let shownStep: Step | null = null;

/** One time through the chosen bars in tempo mode. */
interface Pass {
  /** Speed in percent of the tempo the score gives. */
  speed: number;
  plan: PassPlan;
  /** Time on the context's clock at which the first bar begins. */
  downbeat: number;
  /** For each step of the plan, the frame time its attack is expected at. */
  expected: number[];
  session: TempoSession;
  /** What the clicks play into; cut off to silence them. */
  output: GainNode;
  latency: number;
  tolerance: number;
  /** Table cells of each step: outcome, error, evidence. */
  cells: HTMLTableCellElement[][];
  summary: PassSummary | null;
}

/** Tempo mode from start to stop: one pass, or many when looping. */
interface Run {
  from: number;
  to: number;
  /** The passes so far; the last one may still be going. */
  passes: Pass[];
  /** Whether a pass is going or the next one is about to begin. */
  active: boolean;
}

let run: Run | null = null;

/** Seconds from the beginning of a note to the frame reporting its attack. */
const DETECTION = 0.02;

/** A hit within this many seconds of the beat counts as on time. */
const ON_TIME = 0.05;

// --- Score -----------------------------------------------------------------

const api = new alphaTab.AlphaTabApi(ui.score, {
  core: { fontDirectory: `${import.meta.env.BASE_URL}font/` },
  player: { enablePlayer: false },
});

api.scoreLoaded.on((loaded) => {
  score = loaded;
  bars = barsOf(loaded);
  ui.barFrom.max = ui.barTo.max = String(bars.length);
  ui.barFrom.value = "1";
  ui.barTo.value = String(bars.length);
  showBpm();
  ui.track.replaceChildren(
    ...loaded.tracks.map((track, i) => new Option(track.name || `音軌 ${i + 1}`, String(i))),
  );
  ui.trackLabel.hidden = loaded.tracks.length < 2;
  selectTrack(0, false);
});
api.postRenderFinished.on(() => {
  updateHighlight();
  drawMarks();
});
api.error.on((error) => {
  ui.status.textContent = `樂譜載入失敗：${error.message}`;
});

function selectTrack(index: number, render: boolean): void {
  if (score === null) {
    return;
  }
  steps = extractSteps(score, index);
  if (render) {
    api.renderTracks([score.tracks[index]]);
  }
  endSession();
  ui.progress.textContent =
    steps.length > 0 ? `共 ${steps.length} 個步驟` : "這個音軌沒有可彈奏的音";
}

function loadExercise(id: string): void {
  const exercise = EXERCISES.find((e) => e.id === id) ?? EXERCISES[0];
  sourceName = exercise.id;
  api.tex(exercise.tex);
}

/** The chosen bars, counted from zero, both inclusive. */
function barRange(): { from: number; to: number } {
  const clamp = (value: string, fallback: number) => {
    const bar = Math.round(Number(value)) - 1;
    return Number.isFinite(bar) ? Math.max(0, Math.min(bars.length - 1, bar)) : fallback;
  };
  const from = clamp(ui.barFrom.value, 0);
  return { from, to: Math.max(from, clamp(ui.barTo.value, bars.length - 1)) };
}

/** The tempo the score gives, in quarter notes per minute. */
function scoreTempo(): number {
  return score !== null && score.tempo > 0 ? score.tempo : 120;
}

function chosenSpeed(): number {
  const speed = Number(ui.speed.value);
  return Number.isFinite(speed) && speed > 0 ? Math.max(20, Math.min(200, speed)) : 100;
}

function showBpm(): void {
  ui.bpmText.textContent = `= ${((scoreTempo() * chosenSpeed()) / 100).toFixed(0)} BPM`;
}

function showStepInScore(step: Step | null): void {
  if (step !== shownStep) {
    shownStep = step;
    updateHighlight();
  }
}

function updateHighlight(): void {
  const step = shownStep;
  const bounds = step === null ? null : (api.boundsLookup?.findBeat(step.beat) ?? null);
  if (bounds === null) {
    ui.highlight.hidden = true;
    return;
  }
  const beat = bounds.visualBounds;
  const bar = bounds.barBounds.masterBarBounds.visualBounds;
  ui.highlight.hidden = false;
  ui.highlight.style.left = `${beat.x - 4}px`;
  ui.highlight.style.width = `${beat.w + 8}px`;
  ui.highlight.style.top = `${bar.y}px`;
  ui.highlight.style.height = `${bar.h}px`;
  ui.highlight.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
}

/** How the steps of the current pass went, to be drawn into the score. */
const marks = new Map<Step, string>();

function drawMark(step: Step, kind: string): void {
  const bounds = api.boundsLookup?.findBeat(step.beat) ?? null;
  if (bounds === null) {
    return;
  }
  const beat = bounds.visualBounds;
  const bar = bounds.barBounds.masterBarBounds.visualBounds;
  const mark = document.createElement("div");
  mark.className = `mark ${kind}`;
  mark.style.left = `${beat.x - 2}px`;
  mark.style.width = `${Math.max(beat.w, 8) + 4}px`;
  mark.style.top = `${bar.y + bar.h - 2}px`;
  ui.marks.append(mark);
}

function drawMarks(): void {
  ui.marks.replaceChildren();
  for (const [step, kind] of marks) {
    drawMark(step, kind);
  }
}

function clearMarks(): void {
  marks.clear();
  ui.marks.replaceChildren();
}

// --- Audio -----------------------------------------------------------------

async function refreshDevices(): Promise<void> {
  const selected = ui.device.value;
  const inputs = await listInputs();
  ui.device.replaceChildren(
    new Option("系統預設", ""),
    ...inputs
      .filter((input) => input.deviceId !== "" && input.deviceId !== "default")
      .map((input, i) => new Option(input.label || `輸入 ${i + 1}`, input.deviceId)),
  );
  ui.device.value = [...ui.device.options].some((o) => o.value === selected) ? selected : "";
}

async function startListening(): Promise<boolean> {
  if (capture !== null) {
    return true;
  }
  try {
    capture = await startCapture(ui.device.value, (sampleRate) => {
      const created = new Analyzer(sampleRate);
      analyzer = created;
      return {
        hopSize: created.hopSize,
        onBlock,
        onChannel(choice) {
          channelChoice = choice;
          showInput();
        },
      };
    });
  } catch (error) {
    analyzer = null;
    ui.status.textContent = `無法開啟麥克風：${error instanceof Error ? error.message : String(error)}`;
    return false;
  }
  ui.listen.textContent = "停止聆聽";
  ui.listen.classList.add("active");
  showInput();
  showLatency();
  await refreshDevices();
  return true;
}

/** Waits for the first block, which sets the clocks against each other. */
async function clockReady(): Promise<boolean> {
  for (let i = 0; i < 60 && clockOffset === null && capture !== null; i++) {
    await new Promise((done) => setTimeout(done, 50));
  }
  return clockOffset !== null;
}

/** Shows which device, and which of its channels, is being listened to. */
function showInput(): void {
  if (capture === null) {
    return;
  }
  const channel =
    channelChoice !== null && channelChoice.channels > 1
      ? ` · 聲道 ${channelChoice.channel + 1}/${channelChoice.channels}`
      : "";
  ui.status.textContent = `${capture.label || "麥克風"} · ${capture.sampleRate} Hz${channel}`;
}

async function stopListening(): Promise<void> {
  if (capture === null) {
    return;
  }
  const stopping = capture;
  channelChoice = null;
  tuner.reset();
  stopSession();
  clockOffset = null;
  calibration = null;
  capture = null;
  analyzer = null;
  lastFrame = null;
  smoothedDb = null;
  framesHeard = 0;
  noiseFloorDb = null;
  await stopping.stop();
  ui.listen.textContent = "開始聆聽";
  ui.listen.classList.remove("active");
  ui.status.textContent = "";
}

function onBlock(block: Float32Array, time: number): void {
  if (analyzer === null) {
    return;
  }
  const frame = analyzer.push(block);
  lastFrame = frame;
  clockOffset = time + block.length / analyzer.sampleRate - frame.time;
  if (calibration !== null && frame.onset && frame.rmsDb >= options.gateDb) {
    calibration.attacks.push(frame.time + clockOffset);
  }
  for (const sample of block) {
    if (sample >= CLIP_LEVEL || sample <= -CLIP_LEVEL) {
      lastClipAt = performance.now();
      break;
    }
  }
  tuner.push(frame);
  if (take !== null && running) {
    take.start ??= frame.time - block.length / take.sampleRate;
    if (frame.time - take.start > MAX_TAKE_SECONDS) {
      take.truncated = true;
    } else {
      take.blocks.push(block);
      if (frame.onset) {
        take.onsets.push(frame.time - take.start);
      }
    }
  }
  smoothedDb = smoothedDb === null ? frame.rmsDb : 0.95 * smoothedDb + 0.05 * frame.rmsDb;
  // Skip the first half second, while the smoothing settles.
  if (++framesHeard > 50) {
    noiseFloorDb = Math.min(noiseFloorDb ?? Infinity, smoothedDb);
  }
  if (frame.onset) {
    lastOnsetAt = performance.now();
  }
  if (session !== null && running && !session.done) {
    const result = session.push(frame);
    if (result !== null) {
      onStepAccepted(result);
    }
  }
  const pass = run?.active ? run.passes.at(-1) : undefined;
  if (pass !== undefined && running && !pass.session.done) {
    for (const result of pass.session.push(frame)) {
      onStepTimed(pass, result);
    }
    if (pass.session.done) {
      finishPass(pass);
    }
  }
}

function download(blob: Blob, name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

// --- Wait mode -------------------------------------------------------------

async function startSession(): Promise<void> {
  stopRun();
  const { from, to } = barRange();
  const inRange = steps.filter((step) => step.bar >= from && step.bar <= to);
  if (inRange.length === 0) {
    ui.progress.textContent = "這幾個小節沒有可彈奏的音";
    return;
  }
  if (!(await startListening()) || capture === null) {
    return;
  }
  const tempo = ui.mode.value === "tempo";
  if (tempo && !(await clockReady())) {
    return;
  }
  session = null;
  take = {
    blocks: [],
    sampleRate: capture.sampleRate,
    device: capture.label,
    startedAt: new Date(),
    start: null,
    onsets: [],
    truncated: false,
  };
  ui.export.disabled = false;
  running = true;
  ui.results.replaceChildren();
  ui.passes.replaceChildren();
  clearMarks();
  ui.summary.textContent = "練習中…";
  ui.copy.disabled = true;
  ui.reset.disabled = false;
  ui.stop.disabled = false;
  ui.start.textContent = "重新開始";
  if (tempo) {
    currentTarget = null;
    run = { from, to, passes: [], active: true };
    showColumns(TEMPO_COLUMNS);
    beginPass(run, chosenSpeed(), capture.context.currentTime + 0.4);
    return;
  }
  played = inRange;
  session = new WaitModeSession(played, options);
  currentTarget = compileTarget(played[0]);
  showColumns(WAIT_COLUMNS);
  showStep();
}

/** Ends tempo mode's clicks and judging; what was recorded stays. */
function stopRun(): void {
  if (run === null || !run.active) {
    return;
  }
  run.active = false;
  window.clearTimeout(nextPassTimer);
  run.passes.at(-1)?.output.disconnect();
  ui.calibrate.disabled = false;
}

/** Stops the session where it is. It can still be exported. */
function stopSession(): void {
  const stopped = run?.active || (session !== null && !session.done);
  stopRun();
  running = false;
  ui.stop.disabled = true;
  if (stopped) {
    ui.summary.textContent = "已停止";
    ui.expected.hidden = true;
    currentTarget = null;
    showStepInScore(null);
  }
}

function endSession(): void {
  stopRun();
  session = null;
  run = null;
  take = null;
  running = false;
  ui.export.disabled = true;
  ui.copy.disabled = true;
  currentTarget = null;
  ui.expected.hidden = true;
  ui.reset.disabled = true;
  ui.stop.disabled = true;
  ui.start.textContent = "開始練習";
  clearMarks();
  showStepInScore(null);
}

function showStep(): void {
  if (session === null) {
    return;
  }
  if (session.done) {
    ui.expected.hidden = true;
    ui.stop.disabled = true;
    ui.progress.textContent = `完成 ${played.length} / ${played.length}`;
    showStepInScore(null);
  } else {
    const step = played[session.currentIndex];
    ui.expected.hidden = false;
    ui.expectedLabel.textContent = `請彈：${step.label}`;
    ui.progress.textContent = `步驟 ${session.currentIndex + 1} / ${played.length}`;
    showStepInScore(step);
  }
}

const WAIT_COLUMNS = ["#", "預期", "等待（秒）", "起音到判定（毫秒）", "起音次數", "判定方式", "音量（dBFS）"];
const TEMPO_COLUMNS = ["#", "預期", "結果", "與節拍的誤差（毫秒）", "判定方式"];

function showColumns(columns: string[]): void {
  ui.resultsHead.replaceChildren(
    ...columns.map((text) => {
      const cell = document.createElement("th");
      cell.textContent = text;
      return cell;
    }),
  );
}

function appendRow(texts: string[]): HTMLTableCellElement[] {
  const row = document.createElement("tr");
  const cells = texts.map((text) => {
    const cell = document.createElement("td");
    cell.textContent = text;
    return cell;
  });
  row.replaceChildren(...cells);
  ui.results.append(row);
  return cells;
}

function onStepAccepted(result: StepResult): void {
  if (session === null) {
    return;
  }
  appendRow([
    String(result.index + 1),
    played[result.index].label,
    result.waited.toFixed(2),
    result.latency === null ? "無起音" : (result.latency * 1000).toFixed(0),
    String(result.onsets),
    VIA_LABELS[result.via],
    result.levelDb.toFixed(0),
  ]);

  currentTarget = session.done ? null : compileTarget(played[session.currentIndex]);
  if (session.done) {
    const latencies = session.results
      .map((r) => r.latency)
      .filter((latency): latency is number => latency !== null);
    const mean =
      latencies.length > 0
        ? `${((latencies.reduce((a, b) => a + b, 0) / latencies.length) * 1000).toFixed(0)} 毫秒`
        : "無資料";
    const retried = session.results.filter((r) => r.onsets > 1).length;
    ui.summary.textContent = `完成 ${played.length} 個步驟 · 起音到判定平均 ${mean} · ${retried} 個步驟起音超過一次`;
  }
  ui.copy.disabled = false;
  showStep();
}

// --- Tempo mode ------------------------------------------------------------

let nextPassTimer = 0;

/** The latency the browser lets expect, before any measurement. */
function estimatedLatency(): number {
  if (capture === null) {
    return 0;
  }
  const context = capture.context;
  return (context.outputLatency || context.baseLatency || 0) + capture.inputLatency + DETECTION;
}

/**
 * Time in seconds from a click being scheduled to a note played exactly on
 * it being reported: what the player's notes are shifted by.
 */
function latencySeconds(): number {
  const typed = ui.latency.value.trim();
  return typed !== "" && Number.isFinite(Number(typed)) ? Number(typed) / 1000 : estimatedLatency();
}

function showLatency(): void {
  ui.latency.placeholder = (estimatedLatency() * 1000).toFixed(0);
}

/**
 * Starts a pass whose count-in begins at `start` on the context's clock.
 * The count-in always clicks; the bars themselves only if asked for.
 */
function beginPass(current: Run, speed: number, start: number): void {
  if (capture === null || clockOffset === null) {
    return;
  }
  const context = capture.context;
  const plan = planPass(steps, bars, current.from, current.to, (scoreTempo() * speed) / 100);
  const downbeat = start + plan.countIn;
  const latency = latencySeconds();
  const tolerance = Math.max(0.04, Math.min(0.4, Number(ui.tolerance.value) / 1000 || 0.15));
  const offset = clockOffset;
  const expected = plan.steps.map((step) => downbeat + step.offset + latency - offset);
  const output = context.createGain();
  output.connect(context.destination);
  for (const click of plan.clicks) {
    if (click.offset < 0 || ui.click.checked) {
      playClick(output, downbeat + click.offset, click.accent ? "accent" : "beat");
    }
  }
  ui.results.replaceChildren();
  clearMarks();
  const pass: Pass = {
    speed,
    plan,
    downbeat,
    expected,
    session: new TempoSession(
      plan.steps.map((step, i) => ({
        pitches: steps[step.index].pitches,
        legato: steps[step.index].legato,
        time: expected[i],
      })),
      options,
      { tolerance },
    ),
    output,
    latency,
    tolerance,
    cells: plan.steps.map((step, i) => appendRow([String(i + 1), steps[step.index].label, "", "", ""])),
    summary: null,
  };
  current.passes.push(pass);
  ui.speed.value = String(speed);
  showBpm();
  ui.calibrate.disabled = true;
  ui.expected.hidden = false;
  ui.evidence.replaceChildren();
}

function describeTiming(result: TimedResult): { text: string; kind: string } {
  if (!result.hit) {
    return result.heard ? { text: "彈錯", kind: "miss" } : { text: "沒彈到", kind: "miss" };
  }
  if (result.error === null) {
    return { text: "準（無起音）", kind: "hit" };
  }
  if (Math.abs(result.error) <= ON_TIME) {
    return { text: "準", kind: "hit" };
  }
  return result.error < 0 ? { text: "偏早", kind: "early" } : { text: "偏晚", kind: "late" };
}

function onStepTimed(pass: Pass, result: TimedResult): void {
  const { text, kind } = describeTiming(result);
  const [, , outcome, error, via] = pass.cells[result.index];
  outcome.textContent = text;
  outcome.className = kind === "hit" ? "ok" : kind === "miss" ? "bad" : "off";
  error.textContent =
    result.error === null ? "" : `${result.error >= 0 ? "+" : ""}${(result.error * 1000).toFixed(0)}`;
  via.textContent = result.via === null ? "" : VIA_LABELS[result.via];
  const step = steps[pass.plan.steps[result.index].index];
  marks.set(step, kind);
  drawMark(step, kind);
}

const milliseconds = (seconds: number) => (seconds * 1000).toFixed(0);

function describePass(pass: Pass, summary: PassSummary): string {
  const share = summary.steps > 0 ? Math.round((summary.hits / summary.steps) * 100) : 0;
  const parts = [
    `${pass.speed}%（${pass.plan.bpm.toFixed(0)} BPM）`,
    `命中 ${summary.hits}/${summary.steps}（${share}%）`,
  ];
  if (summary.meanError !== null && summary.bias !== null) {
    parts.push(`平均誤差 ${milliseconds(summary.meanError)} 毫秒`);
    parts.push(
      Math.abs(summary.bias) < 0.015
        ? "沒有明顯搶拍或拖拍"
        : summary.bias < 0
          ? `整體偏早 ${milliseconds(-summary.bias)} 毫秒`
          : `整體偏晚 ${milliseconds(summary.bias)} 毫秒`,
    );
  }
  return parts.join(" · ");
}

function finishPass(pass: Pass): void {
  const current = run;
  if (current === null || capture === null) {
    return;
  }
  const summary = summarize(pass.session.results);
  pass.summary = summary;
  const text = describePass(pass, summary);
  const item = document.createElement("li");
  item.textContent = text;
  ui.passes.append(item);
  ui.copy.disabled = false;
  if (!ui.loop.checked) {
    current.active = false;
    ui.summary.textContent = text;
    ui.expected.hidden = true;
    ui.stop.disabled = true;
    ui.calibrate.disabled = false;
    ui.progress.textContent = "完成";
    showStepInScore(null);
    return;
  }
  const speed = ui.autoSpeed.checked ? nextSpeed(pass.speed, summary, DEFAULT_SPEED_RULE) : pass.speed;
  if (speed !== pass.speed) {
    item.textContent += ` → 加速到 ${speed}%`;
  }
  ui.summary.textContent = text;
  // The next count-in begins on a beat of this pass's grid, so that the
  // pulse carries over, and far enough ahead to be scheduled.
  const context = capture.context;
  const beat = pass.plan.countIn / Math.max(1, pass.plan.clicks.filter((c) => c.offset < 0).length);
  const end = pass.downbeat + pass.plan.duration;
  const beats = Math.max(0, Math.ceil((context.currentTime + 0.15 - end) / beat));
  const start = end + beats * beat;
  nextPassTimer = window.setTimeout(
    () => {
      if (run === current && current.active) {
        beginPass(current, speed, start);
      }
    },
    Math.max(0, (start - context.currentTime - 0.1) * 1000),
  );
}

/** Shows where a running pass is: the count-in, or the step that is due. */
function drawPass(pass: Pass): void {
  if (capture === null) {
    return;
  }
  const context = capture.context;
  // What is heard now was scheduled this long ago.
  const position = context.currentTime - (context.outputLatency || 0) - pass.downbeat;
  const { plan } = pass;
  if (position < 0) {
    const left = plan.clicks.filter((click) => click.offset < 0 && click.offset > position).length;
    ui.progress.textContent = `預備 ${left + 1}`;
    ui.expectedLabel.textContent = `準備：${steps[plan.steps[0].index].label}`;
    showStepInScore(steps[plan.steps[0].index]);
    return;
  }
  let due = 0;
  while (due + 1 < plan.steps.length && plan.steps[due + 1].offset <= position + 0.03) {
    due++;
  }
  const step = steps[plan.steps[due].index];
  ui.progress.textContent = `第 ${run?.passes.length ?? 1} 輪 · 步驟 ${due + 1} / ${plan.steps.length}`;
  ui.expectedLabel.textContent = `現在：${step.label}`;
  showStepInScore(step);
}

// --- Latency ---------------------------------------------------------------

/** A measurement of latency in progress. */
let calibration: { clicks: number[]; attacks: number[] } | null = null;

const LATENCY_KEY = "guitauri.latencyMs";

function storeLatency(): void {
  try {
    localStorage.setItem(LATENCY_KEY, ui.latency.value.trim());
  } catch {
    // Storage may be unavailable; the value then lasts for this visit.
  }
}

function restoreLatency(): void {
  try {
    ui.latency.value = localStorage.getItem(LATENCY_KEY) ?? "";
  } catch {
    ui.latency.value = "";
  }
}

/**
 * Measures the latency with eight clicks. Through speakers the microphone
 * hears the clicks themselves; with headphones the player plucks along.
 */
async function calibrate(): Promise<void> {
  if (calibration !== null || run?.active) {
    return;
  }
  if (!(await startListening()) || capture === null || !(await clockReady())) {
    return;
  }
  const context = capture.context;
  const first = context.currentTime + 1;
  const clicks = Array.from({ length: 8 }, (_, i) => first + i * 0.6);
  const measuring = { clicks, attacks: [] as number[] };
  calibration = measuring;
  for (const time of clicks) {
    playClick(context.destination, time, "cue");
  }
  ui.calibrate.disabled = true;
  ui.calibrateText.textContent =
    "校正中：用喇叭請保持安靜，讓麥克風聽到嗶聲；用耳機請跟著每一聲撥同一條弦。";
  await new Promise((done) => setTimeout(done, (1 + 8 * 0.6 + 0.3) * 1000));
  ui.calibrate.disabled = run?.active ?? false;
  if (calibration !== measuring) {
    ui.calibrateText.textContent = "";
    return;
  }
  calibration = null;
  const measured = measureLatency(clicks, measuring.attacks);
  if (measured === null) {
    ui.calibrateText.textContent =
      "聽到的次數不夠。用喇叭請調大音量；用耳機請跟著每一聲撥弦。";
    return;
  }
  ui.latency.value = milliseconds(measured.latency);
  storeLatency();
  const steady = measured.spread <= 0.03 ? "" : "，但每次差很多，建議再量一次";
  ui.calibrateText.textContent =
    `量到 ${milliseconds(measured.latency)} 毫秒（8 聲中聽到 ${measured.heard} 聲，` +
    `上下差 ${milliseconds(measured.spread)} 毫秒${steady}）`;
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

/**
 * Describes the current session. Times ending in `Seconds` that are not
 * durations count from the start of the recording, so that they can be laid
 * over the exported audio.
 */
function buildReport(recorded: Take) {
  const start = recorded.start ?? 0;
  const samples = recorded.blocks.reduce((sum, block) => sum + block.length, 0);
  const describe = (list: Step[]) =>
    list.map((step, index) => ({
      index,
      label: step.label,
      pitches: step.pitches,
      legato: step.legato,
    }));
  const common = {
    source: sourceName,
    exerciseName: EXERCISES.find((e) => e.id === sourceName)?.name ?? sourceName,
    note: ui.note.value.trim(),
    startedAt: recorded.startedAt.toISOString(),
    device: recorded.device,
    sampleRate: recorded.sampleRate,
    recordedSeconds: round(samples / recorded.sampleRate, 3),
    truncated: recorded.truncated,
    noiseFloorDb: noiseFloorDb === null ? null : round(noiseFloorDb, 1),
    options,
    onsetsSeconds: recorded.onsets.map((time) => round(time, 3)),
  };
  if (run !== null) {
    // The steps of a pass are those of its plan, in the same order.
    const inRange = run.passes[0]?.plan.steps.map((step) => steps[step.index]) ?? [];
    return {
      ...common,
      mode: "tempo",
      bars: { from: run.from + 1, to: run.to + 1 },
      scoreTempo: scoreTempo(),
      steps: describe(inRange),
      passes: run.passes.map((pass) => ({
        speedPercent: pass.speed,
        bpm: round(pass.plan.bpm, 2),
        latencySeconds: round(pass.latency, 3),
        toleranceSeconds: pass.tolerance,
        finished: pass.summary !== null,
        // When each attack was expected to be detected; compare with
        // `onsetsSeconds`.
        expectedSeconds: pass.expected.map((time) => round(time - start, 3)),
        results: pass.session.results.map((r) =>
          r === null
            ? null
            : {
                index: r.index,
                hit: r.hit,
                errorSeconds: r.error === null ? null : round(r.error, 3),
                heard: r.heard,
                via: r.via,
                decidedAtSeconds: round(r.decidedAt - start, 3),
              },
        ),
      })),
    };
  }
  return {
    ...common,
    mode: "wait",
    steps: describe(played),
    results: (session?.results ?? []).map((r) => ({
      index: r.index,
      label: played[r.index].label,
      pitches: played[r.index].pitches,
      acceptedAtSeconds: round(r.acceptedAt - start, 3),
      waitedSeconds: round(r.waited, 3),
      latencySeconds: r.latency === null ? null : round(r.latency, 3),
      onsets: r.onsets,
      via: r.via,
      levelDb: round(r.levelDb, 1),
    })),
  };
}

/** Names exported files after the exercise and the time the take started. */
function exportName(recorded: Take): string {
  const source = sourceName.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}_-]+/gu, "-");
  const t = recorded.startedAt;
  const pad = (value: number) => String(value).padStart(2, "0");
  const stamp =
    `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}` +
    `-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
  return `${source || "score"}_${stamp}`;
}

/** Downloads the session's audio and its description under one name. */
function exportSample(): void {
  if ((session === null && run === null) || take === null) {
    return;
  }
  const name = exportName(take);
  const report = { ...buildReport(take), audioFile: `${name}.wav` };
  download(encodeWav(take.blocks, take.sampleRate), `${name}.wav`);
  download(
    new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
    `${name}.json`,
  );
}

async function copyResults(): Promise<void> {
  if ((session === null && run === null) || take === null) {
    return;
  }
  const report = buildReport(take);
  await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
  ui.copy.textContent = "已複製";
  setTimeout(() => {
    ui.copy.textContent = "複製結果 JSON";
  }, 1500);
}

// --- Live display ----------------------------------------------------------

const chromaBars = PITCH_CLASS_NAMES.map((name) => {
  const column = document.createElement("div");
  const bar = document.createElement("div");
  bar.className = "bar";
  const label = document.createElement("span");
  label.textContent = name;
  column.append(bar, label);
  ui.chroma.append(column);
  return bar;
});

function chip(text: string, state: "ok" | "bad" | "skip"): string {
  return `<span class="chip ${state}">${text}</span>`;
}

function evidenceHtml(frame: Frame, target: CompiledTarget): string {
  if (target.pitches.length > 1) {
    const evidence = chordEvidence(
      frame.peaks,
      target,
      session?.chordReference ?? 0,
      session?.chordBefore ?? null,
    );
    const chips = target.pitches.map((pitch, i) => {
      const strength = evidence.strengths[i];
      const name = midiToName(pitch);
      if (strength === null) {
        return chip(`${name} 無法單獨確認`, "skip");
      }
      return chip(`${name} ${strength.toFixed(2)}`, strength >= options.chordMinEvidence ? "ok" : "bad");
    });
    const share = evidence.unexplained;
    chips.push(
      chip(
        `非預期能量 ${(share * 100).toFixed(0)}%`,
        share <= options.chordMaxUnexplained ? "ok" : "bad",
      ),
      chip(
        `最強的非預期音 ${evidence.foreign.toFixed(2)}`,
        evidence.foreign <= options.chordMaxForeign ? "ok" : "bad",
      ),
    );
    return chips.join("");
  }
  const pitch = frame.pitch;
  if (pitch === null) {
    return chip("沒有聲音", "skip");
  }
  const off = pitch.midi - target.pitches[0];
  const odd = oddHarmonicShare(frame.peaks, pitch.frequency);
  const chips = [
    chip(
      `音高：聽到 ${midiToName(pitch.midi)}（差 ${off >= 0 ? "+" : ""}${(off * 100).toFixed(0)} 音分）`,
      Math.abs(off) <= options.toleranceCents / 100 ? "ok" : "bad",
    ),
    chip(`清晰度 ${pitch.clarity.toFixed(2)}`, pitch.clarity >= options.minClarity ? "ok" : "bad"),
    chip(`奇次泛音 ${odd.toFixed(2)}`, odd >= options.minOddShare ? "ok" : "bad"),
  ];
  // The other way a single note can match, which needs no clear pitch.
  const spectral = session?.noteEvidence ?? null;
  if (spectral !== null) {
    chips.push(
      chip(
        `頻譜：基頻強度 ${spectral.strength.toFixed(2)}`,
        spectral.strength >= options.chordMinEvidence ? "ok" : "bad",
      ),
      chip(`上升 ${spectral.rise.toFixed(1)} 倍`, spectral.rise >= options.noteMinRise ? "ok" : "bad"),
      chip(
        `一起變強的泛音 ${spectral.harmonicsGrown}/${spectral.harmonicsNeeded}`,
        spectral.harmonicsGrown >= spectral.harmonicsNeeded ? "ok" : "bad",
      ),
      chip(spectral.lowerNote ? "出現更低的音" : "沒有更低的音", spectral.lowerNote ? "bad" : "ok"),
      chip(`相對音量 ${(spectral.levelShare * 100).toFixed(0)}%`, "skip"),
    );
  }
  return chips.join("");
}

/** Within this many cents a string counts as in tune. */
const IN_TUNE_CENTS = 5;

const tunerButtons = [null, ...STANDARD_TUNING.keys()].map((string) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent =
    string === null
      ? "自動"
      : `${STANDARD_TUNING.length - string} 弦 ${midiToName(STANDARD_TUNING[string])}`;
  button.addEventListener("click", () => {
    tuner.locked = string;
    tuner.reset();
  });
  ui.tunerStrings.append(button);
  return { string, button };
});

function drawTuner(time: number): void {
  const reading = tuner.read(time);
  for (const { string, button } of tunerButtons) {
    // The chosen mode, and in automatic mode also the string that is heard.
    button.classList.toggle(
      "active",
      string === tuner.locked || (string !== null && tuner.locked === null && string === reading?.string),
    );
  }
  ui.tunerNeedle.hidden = reading === null;
  if (reading === null) {
    ui.tunerText.textContent = "一次只彈一條空弦，其他弦先按住不要響。";
    return;
  }
  const cents = Math.round(reading.cents);
  const inTune = Math.abs(cents) <= IN_TUNE_CENTS;
  ui.tunerNeedle.style.left = `${50 + Math.max(-50, Math.min(50, reading.cents))}%`;
  ui.tunerNeedle.classList.toggle("in-tune", inTune);
  const name = `${STANDARD_TUNING.length - reading.string} 弦 ${midiToName(STANDARD_TUNING[reading.string])}`;
  const verdict = inTune ? "準了" : cents < 0 ? `偏低 ${-cents} 音分，轉緊` : `偏高 ${cents} 音分，放鬆`;
  ui.tunerText.textContent = `${name}：${verdict}`;
}

let shownEvidence = "";

/** The metronome of its own section, with a context of its own. */
let metronome: Metronome | null = null;

function toggleMetronome(): void {
  if (metronome?.running) {
    metronome.stop();
  } else {
    metronome ??= new Metronome(new AudioContext({ latencyHint: "interactive" }));
    const bpm = Math.max(30, Math.min(300, Number(ui.metroBpm.value) || 80));
    const beats = Math.max(1, Math.min(12, Math.round(Number(ui.metroBeats.value)) || 4));
    metronome.start(bpm, beats);
  }
  ui.metroToggle.textContent = metronome.running ? "停止" : "開始";
  ui.metroToggle.classList.toggle("active", metronome.running);
}

function drawMetronome(): void {
  const beat = metronome?.running ? metronome.beatNow() : -1;
  const beats = Math.max(1, Math.round(Number(ui.metroBeats.value)) || 4);
  ui.metroLamp.classList.toggle("on", beat >= 0 && (metronome?.sinceBeat() ?? 1) < 0.1);
  ui.metroBeat.textContent = beat >= 0 ? `${(beat % beats) + 1} / ${beats}` : "";
}

function draw(): void {
  requestAnimationFrame(draw);
  drawMetronome();
  const pass = run?.active ? run.passes.at(-1) : undefined;
  if (pass !== undefined) {
    drawPass(pass);
  }
  const frame = lastFrame;
  if (frame === null || analyzer === null) {
    return;
  }
  drawTuner(frame.time);
  const level = Math.max(0, Math.min(1, (frame.rmsDb + 70) / 70));
  ui.level.style.width = `${(level * 100).toFixed(1)}%`;
  const floor = noiseFloorDb === null ? "" : ` · 底噪 ${noiseFloorDb.toFixed(0)}`;
  const tooLow = noiseFloorDb !== null && noiseFloorDb > options.gateDb - 6;
  const clipped = performance.now() - lastClipAt < 2000;
  ui.level.classList.toggle("clipped", clipped);
  ui.levelText.textContent = clipped
    ? `${frame.rmsDb.toFixed(0)} dBFS · 過載，請調低輸入增益`
    : `${frame.rmsDb.toFixed(0)} dBFS${floor}${tooLow ? "（接近音量門檻）" : ""}`;
  ui.onset.classList.toggle("on", performance.now() - lastOnsetAt < 150);
  ui.flux.textContent = `變化 ${analyzer.flux.toFixed(2)}`;

  const pitch = frame.pitch;
  if (pitch !== null && pitch.clarity >= options.minClarity) {
    const cents = centsOff(pitch.midi);
    ui.pitch.textContent = `${midiToName(pitch.midi)} ${cents >= 0 ? "+" : ""}${cents}¢`;
    ui.pitchDetail.textContent = `${pitch.frequency.toFixed(1)} Hz · 清晰度 ${pitch.clarity.toFixed(2)}`;
  } else {
    ui.pitch.textContent = "—";
    ui.pitchDetail.textContent =
      pitch === null ? "太小聲" : `沒有明確的單音 · 清晰度 ${pitch.clarity.toFixed(2)}`;
  }

  let strongest = 0;
  for (let i = 0; i < 12; i++) {
    strongest = Math.max(strongest, frame.chroma[i]);
  }
  const audible = frame.rmsDb >= options.gateDb && strongest > 0;
  chromaBars.forEach((bar, i) => {
    bar.style.height = audible ? `${((frame.chroma[i] / strongest) * 100).toFixed(0)}%` : "0";
  });

  if (currentTarget !== null) {
    const html = evidenceHtml(frame, currentTarget);
    if (html !== shownEvidence) {
      shownEvidence = html;
      ui.evidence.innerHTML = html;
    }
  }
}

// --- Settings --------------------------------------------------------------

interface Setting {
  key: keyof VerifierOptions;
  label: string;
  min: number;
  max: number;
  step: number;
}

const SETTINGS: Setting[] = [
  { key: "toleranceCents", label: "單音：容許偏差（音分）", min: 10, max: 100, step: 5 },
  { key: "minClarity", label: "單音：最低清晰度", min: 0.5, max: 0.98, step: 0.01 },
  { key: "minOddShare", label: "單音：最低奇次泛音比例", min: 0, max: 0.5, step: 0.01 },
  { key: "chordMinEvidence", label: "頻譜判定：各音最低強度", min: 0.02, max: 0.5, step: 0.01 },
  { key: "chordMaxUnexplained", label: "和弦：非預期能量上限", min: 0.05, max: 0.6, step: 0.01 },
  { key: "chordMaxForeign", label: "和弦：單一非預期音的強度上限", min: 0.02, max: 0.5, step: 0.01 },
  { key: "noteMinRise", label: "單音：基頻上升倍數", min: 1, max: 3, step: 0.05 },
  { key: "harmonicMinProminence", label: "單音：泛音高出雜訊的倍數", min: 2, max: 20, step: 0.5 },
  { key: "settle", label: "頻譜判定：起音後等待（秒）", min: 0.05, max: 0.3, step: 0.01 },
  { key: "stableFrames", label: "連續符合的幀數", min: 1, max: 10, step: 1 },
  { key: "gateDb", label: "音量門檻（dBFS）", min: -70, max: -20, step: 1 },
];

for (const setting of SETTINGS) {
  const label = document.createElement("label");
  const name = document.createElement("span");
  name.textContent = setting.label;
  const value = document.createElement("span");
  value.className = "number";
  value.textContent = String(options[setting.key]);
  const input = document.createElement("input");
  input.type = "range";
  input.min = String(setting.min);
  input.max = String(setting.max);
  input.step = String(setting.step);
  input.value = String(options[setting.key]);
  input.addEventListener("input", () => {
    options[setting.key] = Number(input.value);
    value.textContent = input.value;
  });
  label.append(name, value, input);
  ui.settings.append(label);
}

// --- Wiring ----------------------------------------------------------------

ui.exercise.replaceChildren(...EXERCISES.map((e) => new Option(e.name, e.id)));
ui.exercise.addEventListener("change", () => {
  ui.file.value = "";
  loadExercise(ui.exercise.value);
});
ui.file.addEventListener("change", async () => {
  const file = ui.file.files?.[0];
  if (file === undefined) {
    return;
  }
  sourceName = file.name;
  api.load(new Uint8Array(await file.arrayBuffer()));
});
ui.track.addEventListener("change", () => {
  selectTrack(Number(ui.track.value), true);
});
ui.listen.addEventListener("click", () => {
  void (capture === null ? startListening() : stopListening());
});
ui.device.addEventListener("change", async () => {
  if (capture !== null) {
    await stopListening();
    await startListening();
  }
});
ui.export.addEventListener("click", exportSample);
ui.start.addEventListener("click", () => {
  void startSession();
});
ui.reset.addEventListener("click", () => {
  void startSession();
});
ui.stop.addEventListener("click", stopSession);
ui.mode.addEventListener("change", () => {
  ui.tempoControls.hidden = ui.mode.value !== "tempo";
  endSession();
});
ui.speed.addEventListener("input", showBpm);
ui.latency.addEventListener("change", storeLatency);
ui.calibrate.addEventListener("click", () => {
  void calibrate();
});
ui.metroToggle.addEventListener("click", toggleMetronome);
for (const input of [ui.metroBpm, ui.metroBeats]) {
  input.addEventListener("change", () => {
    if (metronome?.running) {
      metronome.stop();
      toggleMetronome();
    }
  });
}
ui.copy.addEventListener("click", () => {
  void copyResults();
});

if (navigator.mediaDevices === undefined) {
  ui.status.textContent = "這個頁面需要在 localhost 或 HTTPS 下開啟才能使用麥克風。";
  ui.listen.disabled = true;
  ui.start.disabled = true;
} else {
  void refreshDevices();
  navigator.mediaDevices.addEventListener("devicechange", () => {
    void refreshDevices();
  });
}

// --- Updates ---------------------------------------------------------------

let update: AvailableUpdate | null = null;

/** Looks for a newer version; says so only when asked to by a click. */
async function lookForUpdate(asked: boolean): Promise<void> {
  ui.update.disabled = true;
  if (asked) {
    ui.updateText.textContent = "檢查中…";
  }
  try {
    update = await findUpdate();
    ui.update.textContent = update === null ? "檢查更新" : `更新到 ${update.version} 並重新啟動`;
    ui.updateText.textContent = update === null && asked ? "已經是最新版" : "";
  } catch (error) {
    // Being offline is no news at startup.
    ui.updateText.textContent = asked
      ? `檢查更新失敗：${error instanceof Error ? error.message : String(error)}`
      : "";
  }
  ui.update.disabled = false;
}

async function installUpdate(found: AvailableUpdate): Promise<void> {
  ui.update.disabled = true;
  try {
    await found.install((share) => {
      ui.updateText.textContent =
        share === null ? "下載中…" : `下載中… ${Math.round(share * 100)}%`;
    });
  } catch (error) {
    ui.updateText.textContent = `更新失敗：${error instanceof Error ? error.message : String(error)}`;
    ui.update.disabled = false;
  }
}

if (isDesktopApp()) {
  ui.update.hidden = false;
  ui.update.addEventListener("click", () => {
    void (update === null ? lookForUpdate(true) : installUpdate(update));
  });
  void appVersion().then((version) => {
    ui.version.textContent = `v${version}`;
  });
  void lookForUpdate(false);
}

restoreLatency();
showColumns(WAIT_COLUMNS);
loadExercise(EXERCISES[0].id);
requestAnimationFrame(draw);
