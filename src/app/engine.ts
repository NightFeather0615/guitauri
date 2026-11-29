/**
 * Everything behind the screens: listening, judging a practice session,
 * measuring latency, and remembering what was practised. The screens read
 * the signals exported here and call the functions; nothing here touches
 * the page.
 */
import type * as alphaTab from "@coderline/alphatab";
import { batch, type Signal, signal } from "@preact/signals";
import { type Capture, type ChannelChoice, encodeWav, listInputs, startCapture } from "../audio";
import { BackingRender, type BackingRequest } from "../backing";
import { chordPitches, chordVoicings, findChord } from "../chords";
import { align } from "../dsp/align";
import { Stretch } from "../dsp/stretch";
import { Analyzer, type Frame } from "../dsp/analyzer";
import { ChangeCounter } from "../dsp/changes";
import { midiToName } from "../dsp/notes";
import { WaitModeSession } from "../dsp/session";
import {
  layOut,
  readPattern,
  STRUM_TOLERANCE,
  StrumDetector,
  StrumJudge,
  type StrumPattern,
} from "../dsp/strum";
import { type TimedResult, TempoSession } from "../dsp/tempo";
import { Tuner, type TunerReading, TuningCheck } from "../dsp/tuner";
import type { MatchKind } from "../dsp/verifier";
import { type ClickKind, beatKind, measureLatency, Metronome, playClick } from "../metronome";
import {
  DEFAULT_SPEED_RULE,
  type Detail,
  nextSpeed,
  nextStage,
  type PassPlan,
  planPass,
  stepsFor,
  summarize,
} from "../plan";
import { streaks } from "../lane";
import { type BarInfo, barsOf, extractSteps, type Step, TICKS_PER_QUARTER, writtenNotes } from "../score";
import { download } from "./download";
import {
  changesSource,
  loadHistory,
  type PassRecord,
  type PracticeRecord,
  saveHistory,
  strumSource,
  TUNING_SOURCE,
} from "./history";
import type { Message } from "./i18n";
import { addAudio, listAudio, loadScore, type Piece, removeAudio } from "./library";
import { audioAmong, readKept, type Recording, segmentOf, type Stem, stemNames, writeKept } from "./recording";
import { timedSource } from "./routine";
import { type Judging, judgingFor, loadSettings, saveSettings, type Settings } from "./settings";

// --- Settings and history ----------------------------------------------------

export const settings = signal<Settings>(loadSettings());
export const history = signal<PracticeRecord[]>(loadHistory());

export function updateSettings(patch: Partial<Settings>): void {
  settings.value = { ...settings.value, ...patch };
  saveSettings(settings.value);
}

function currentJudging(): Judging {
  return judgingFor(settings.value.strictness, settings.value.overrides);
}

/** What went wrong, in the words of whatever failed. */
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Schedules a click of the metronome, in the sound that is chosen. */
function click(output: AudioNode, time: number, kind: ClickKind): void {
  playClick(output, time, kind, settings.value.clickSound);
}

/** Sets a signal only when the value differs, to spare the screen. */
function set<T>(target: Signal<T>, value: T): void {
  if (target.value !== value) {
    target.value = value;
  }
}

// --- Listening ---------------------------------------------------------------

export const listening = signal(false);
/** The name of the input device, or an empty string when it has none. */
export const inputLabel = signal("");
export const inputError = signal<Message | null>(null);
export const channel = signal<ChannelChoice | null>(null);
export const devices = signal<MediaDeviceInfo[]>([]);
/** Level of the input in dBFS, rounded, or null when not listening. */
export const levelDb = signal<number | null>(null);
/** The quietest level since listening began: the room without playing. */
export const noiseFloorDb = signal<number | null>(null);
export const clipped = signal(false);
/** The note heard right now, when it is a clear single one. */
export const heardNote = signal("");
/** What the tuner reads, with cents rounded; the string it is locked to. */
export const tuning = signal<TunerReading | null>(null);
export const tunerLock = signal<number | null>(null);
/** The latency the browser lets expect, in milliseconds. */
export const latencyEstimate = signal(0);

/** Samples at or beyond this level count as clipped. */
const CLIP_LEVEL = 0.985;

/** Seconds from the beginning of a note to the frame reporting its attack. */
const DETECTION = 0.02;

let capture: Capture | null = null;
let analyzer: Analyzer | null = null;
let lastFrame: Frame | null = null;
let lastClipAt = -Infinity;
let smoothedDb: number | null = null;
let framesHeard = 0;
const tuner = new Tuner();

/**
 * What to add to the time of a frame to get the time on the clock of the
 * audio context at which the frame ended. Null until the first block.
 */
let clockOffset: number | null = null;

export async function refreshDevices(): Promise<void> {
  if (navigator.mediaDevices === undefined) {
    return;
  }
  const inputs = await listInputs();
  devices.value = inputs.filter((input) => input.deviceId !== "" && input.deviceId !== "default");
}

/** Whether the page may use a microphone at all. */
export function canListen(): boolean {
  return navigator.mediaDevices !== undefined;
}

export async function listen(): Promise<boolean> {
  if (capture !== null) {
    return true;
  }
  if (!canListen()) {
    inputError.value = { key: "input.needsSecure" };
    return false;
  }
  try {
    capture = await startCapture(settings.value.deviceId, (sampleRate) => {
      const created = new Analyzer(sampleRate);
      analyzer = created;
      return {
        hopSize: created.hopSize,
        onBlock,
        onChannel(choice) {
          channel.value = choice;
        },
      };
    });
  } catch (error) {
    analyzer = null;
    inputError.value = { key: "input.failed", params: { reason: reasonOf(error) } };
    return false;
  }
  const context = capture.context;
  batch(() => {
    listening.value = true;
    inputError.value = null;
    inputLabel.value = capture?.label ?? "";
    latencyEstimate.value = Math.round(
      ((context.outputLatency || context.baseLatency || 0) + (capture?.inputLatency ?? 0) + DETECTION) * 1000,
    );
  });
  void refreshDevices();
  return true;
}

export async function stopListening(): Promise<void> {
  if (capture === null) {
    return;
  }
  stopPractice();
  stopChanges();
  const stopping = capture;
  capture = null;
  analyzer = null;
  lastFrame = null;
  clockOffset = null;
  calibrating = null;
  smoothedDb = null;
  framesHeard = 0;
  tuner.reset();
  batch(() => {
    listening.value = false;
    channel.value = null;
    levelDb.value = null;
    noiseFloorDb.value = null;
    tuning.value = null;
    heardNote.value = "";
  });
  await stopping.stop();
}

/** Chooses the input device, and listens to it at once if listening. */
export async function chooseDevice(deviceId: string): Promise<void> {
  updateSettings({ deviceId });
  if (capture !== null) {
    await stopListening();
    await listen();
  }
}

export function lockTuner(string: number | null): void {
  tuner.locked = string;
  tuner.reset();
  tunerLock.value = string;
}

/** Waits for the first block, which sets the clocks against each other. */
async function clockReady(): Promise<boolean> {
  for (let i = 0; i < 60 && clockOffset === null && capture !== null; i++) {
    await new Promise((done) => setTimeout(done, 50));
  }
  return clockOffset !== null;
}

/**
 * Time in seconds from a click being scheduled to a note played exactly on
 * it being reported: what the player's notes are shifted by.
 */
function latencySeconds(): number {
  return (settings.value.latencyMs ?? latencyEstimate.value) / 1000;
}

// --- The piece ---------------------------------------------------------------

export const piece = signal<Piece | null>(null);
export const score = signal<alphaTab.model.Score | null>(null);
export const trackIndex = signal(0);
/** Every step of the chosen track, and the bars of the score. */
export const steps = signal<Step[]>([]);
export const bars = signal<BarInfo[]>([]);
export const pieceError = signal<Message | null>(null);

/** Opens a piece for practice, ending whatever was going on. */
export async function openPiece(opened: Piece): Promise<void> {
  endPractice();
  endChanges();
  stopAudition();
  try {
    const loaded = await loadScore(opened.id);
    mixed = null;
    batch(() => {
      piece.value = opened;
      score.value = loaded;
      trackIndex.value = 0;
      bars.value = barsOf(loaded);
      steps.value = extractSteps(loaded, 0);
      pieceError.value = null;
      recording.value = null;
      recordingError.value = null;
    });
    await loadRecording(opened.id);
  } catch (error) {
    pieceError.value = { key: "piece.failed", params: { reason: reasonOf(error) } };
  }
}

export function chooseTrack(index: number): void {
  if (score.value === null) {
    return;
  }
  endPractice();
  batch(() => {
    trackIndex.value = index;
    steps.value = extractSteps(score.value as alphaTab.model.Score, index);
  });
}

/** The tempo the score gives, in quarter notes per minute. */
export function scoreTempo(): number {
  const tempo = score.value?.tempo ?? 0;
  return tempo > 0 ? tempo : 120;
}

// --- Practice ----------------------------------------------------------------

/** How a session is to run. Bars count from zero and are both inclusive. */
export interface PracticeConfig {
  mode: "wait" | "tempo";
  from: number;
  to: number;
  /** Tempo mode: speed in percent of the score's tempo. */
  speed: number;
  loop: boolean;
  autoSpeed: boolean;
  /** Whether the metronome clicks beyond the count-in. */
  click: boolean;
  /** Tempo mode: whether the other tracks of the score play along. */
  backing: boolean;
  /** Tempo mode: whether the track that is practised plays along. */
  guide: boolean;
  /**
   * Tempo mode: whether the recording of the piece plays along, in place of
   * its tracks. Full speed is then the tempo of the recording.
   */
  recording: boolean;
  /**
   * How many of the notes are asked for. In a loop that moves on by itself,
   * a pass that went well brings more of them, before it brings more speed.
   */
  detail: Detail;
}

/** How one step went. */
export interface Outcome {
  kind: "hit" | "early" | "late" | "miss";
  /** For a miss: whether something was played in its place. */
  heard: boolean;
  /** Seconds from the beat; positive is late. Null without a timing. */
  error: number | null;
  via: MatchKind | null;
}

export type Phase = "idle" | "countIn" | "playing" | "finished" | "stopped";

export const phase = signal<Phase>("idle");
export const mode = signal<"wait" | "tempo">("wait");
/** The steps being played, in order, and how each went so far. */
export const rangeSteps = signal<Step[]>([]);
export const outcomes = signal<(Outcome | null)[]>([]);
/** Index into `rangeSteps` of the step that is due, or -1. */
export const currentStep = signal(-1);
/** Beats left of the count-in, or null outside it. */
export const countIn = signal<number | null>(null);
/** Tempo mode: the pass that is going, counted from one, and its speed. */
export const passNumber = signal(0);
export const passSpeed = signal(100);
/** Tempo mode: how many of the notes the pass that is going asks for. */
export const passDetail = signal<Detail>("all");
export const passBpm = signal(0);
/** Tempo mode: the passes of this session that were played to the end. */
export const passes = signal<PassRecord[]>([]);
/** Tempo mode: how the pass that is going, or went last, is laid out in time. */
export const passPlan = signal<PassPlan | null>(null);
/** Wait mode: attacks heard for the current step. */
export const attempts = signal(0);
/** Wait mode: steps that needed more than one attack. */
export const retried = signal(0);
/** Whether a recording of the session exists that can be exported. */
export const canExport = signal(false);
/** Whether what is to play along is being made ready before a session. */
export const preparingBacking = signal(false);
export const backingError = signal<Message | null>(null);

/** A hit within this many seconds of the beat counts as on time. */
const ON_TIME = 0.05;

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
  truncated: boolean;
}

/** Longest take that is kept, in seconds. */
const MAX_TAKE_SECONDS = 600;

/** One time through the chosen bars in tempo mode. */
interface Pass {
  speed: number;
  detail: Detail;
  /** Every step of the track that the pass may ask for, as the plan counts them. */
  steps: readonly Step[];
  plan: PassPlan;
  /** Time on the context's clock at which the first bar begins. */
  downbeat: number;
  /** For each step of the plan, the frame time its attack is expected at. */
  expected: number[];
  session: TempoSession;
  /** What the clicks play into; cut off to silence them. */
  output: GainNode;
  /** What plays along, and what sets how loud it is. */
  backing: AudioBufferSourceNode | null;
  backingLevel: GainNode | null;
  latency: number;
  tolerance: number;
}

let config: PracticeConfig | null = null;
let judging: Judging = currentJudging();
let take: Take | null = null;
let running = false;
let waitSession: WaitModeSession | null = null;
let pass: Pass | null = null;
let finishedPasses: Pass[] = [];
let nextPassTimer = 0;
let sessionStartedAt = 0;
/** Counts the sessions asked for; one that waits gives up when it moves on. */
let asked = 0;

// What plays along is rendered ahead of a pass, since alphaTab's player has a
// clock of its own: only audio on the clock of the clicks stays on the beat.

/** Seconds of audio rendered at a time, between which the page gets its turn. */
const RENDER_STEP = 0.5;

/** How many backings are kept, and how many seconds of them at most. */
const MAX_BACKINGS = 3;
const MAX_BACKING_SECONDS = 600;

interface Backing {
  made: Promise<AudioBuffer | null>;
  /** The audio once it is there. */
  buffer: AudioBuffer | null;
}

/** The backings rendered lately, the one used last at the end. */
const backings = new Map<string, Backing>();
/** Renders take their turns, so as not to slow each other down. */
let rendering: Promise<unknown> = Promise.resolve();
let soundFont: Promise<Uint8Array> | null = null;

function loadSoundFont(): Promise<Uint8Array> {
  if (soundFont === null) {
    const loading = fetch(`${import.meta.env.BASE_URL}soundfont/sonivox.sf2`).then(async (response) => {
      if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`);
      }
      return new Uint8Array(await response.arrayBuffer());
    });
    soundFont = loading;
    loading.catch(() => {
      soundFont = null;
    });
  }
  return soundFont;
}

/** The tracks that play along in a session set up as `set`. */
function heardTracks(set: PracticeConfig): number[] {
  if (set.mode !== "tempo" || set.recording) {
    return [];
  }
  const tracks = score.value?.tracks ?? [];
  return tracks.map((_, i) => i).filter((i) => (i === trackIndex.value ? set.guide : set.backing));
}

async function renderBacking(request: Omit<BackingRequest, "soundFont">): Promise<AudioBuffer | null> {
  const render = new BackingRender({ ...request, soundFont: await loadSoundFont() });
  if (render.frames === 0) {
    return null;
  }
  const buffer = new AudioBuffer({ numberOfChannels: 2, length: render.frames, sampleRate: request.sampleRate });
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  while (!render.step(left, right, RENDER_STEP)) {
    await new Promise((turn) => setTimeout(turn, 0));
  }
  return buffer;
}

/**
 * The tempo of a pass at `speed`. With the recording, full speed is the
 * tempo the recording runs at, which need not be the one the score gives.
 */
function tempoOf(set: PracticeConfig, speed: number): number {
  const placed = set.recording ? recording.value?.placement : null;
  return ((placed != null ? placed.bpm : scoreTempo()) * speed) / 100;
}

/** What names the backing of a pass at `speed`, or null if nothing plays along. */
function backingKey(set: PracticeConfig, speed: number): string | null {
  const tracks = heardTracks(set);
  if (piece.value === null || capture === null || tracks.length === 0) {
    return null;
  }
  return [piece.value.id, tracks.join("+"), set.from, set.to, tempoOf(set, speed), capture.sampleRate].join("|");
}

/** The backing of a pass at `speed`, rendered now unless it is there. */
function backingFor(set: PracticeConfig, speed: number): Promise<AudioBuffer | null> {
  const key = backingKey(set, speed);
  const shown = score.value;
  if (key === null || shown === null || capture === null) {
    return Promise.resolve(null);
  }
  const known = backings.get(key);
  if (known !== undefined) {
    backings.delete(key);
    backings.set(key, known);
    return known.made;
  }
  const request = {
    score: shown,
    tracks: heardTracks(set),
    from: set.from,
    to: set.to,
    bpm: tempoOf(set, speed),
    sampleRate: capture.sampleRate,
  };
  const entry: Backing = { made: rendering.then(() => renderBacking(request)), buffer: null };
  rendering = entry.made.catch(() => null);
  backings.set(key, entry);
  entry.made.then(
    (buffer) => {
      entry.buffer = buffer;
    },
    () => {
      if (backings.get(key) === entry) {
        backings.delete(key);
      }
    },
  );
  // The oldest go first, but never the one just asked for.
  const seconds = () => [...backings.values()].reduce((sum, one) => sum + (one.buffer?.duration ?? 0), 0);
  while (backings.size > 1 && (backings.size > MAX_BACKINGS || seconds() > MAX_BACKING_SECONDS)) {
    backings.delete(backings.keys().next().value as string);
  }
  return entry.made;
}

/** Sets how loud what plays along is, 0 to 1, also for the pass that is going. */
export function setBackingVolume(volume: number): void {
  updateSettings({ backingVolume: volume });
  if (pass?.backingLevel != null) {
    pass.backingLevel.gain.value = volume;
  }
}

function describeTimed(result: TimedResult): Outcome {
  const base = { error: result.error, via: result.via, heard: result.heard };
  if (!result.hit) {
    return { ...base, kind: "miss" };
  }
  if (result.error === null || Math.abs(result.error) <= ON_TIME) {
    return { ...base, kind: "hit" };
  }
  return { ...base, kind: result.error < 0 ? "early" : "late" };
}

/** Starts a session on the open piece. Returns false if it could not. */
export async function startPractice(requested: PracticeConfig): Promise<boolean> {
  // The recording plays along only where there is one, and it has its place.
  const wanted: PracticeConfig =
    requested.mode === "tempo" && requested.recording && recordingReady()
      ? requested
      : { ...requested, recording: false };
  stopRun();
  stopAudition();
  endChanges();
  endTimed();
  endStrum();
  endTuning();
  const inRange = stepsFor(steps.value, bars.value, wanted.from, wanted.to, wanted.detail).filter(
    (step) => step.bar >= wanted.from && step.bar <= wanted.to,
  );
  if (inRange.length === 0) {
    pieceError.value = { key: "piece.noNotes" };
    return false;
  }
  if (!(await listen()) || capture === null) {
    return false;
  }
  if (wanted.mode === "tempo" && !(await clockReady())) {
    return false;
  }
  const mine = ++asked;
  backingError.value = null;
  if (wanted.recording || heardTracks(wanted).length > 0) {
    preparingBacking.value = true;
    try {
      await (wanted.recording
        ? recordingPart(wanted.from, wanted.to, wanted.speed)
        : backingFor(wanted, wanted.speed));
    } catch (error) {
      // Without it, the session is still worth having.
      backingError.value = { key: "practice.backingFailed", params: { reason: reasonOf(error) } };
    }
    if (mine !== asked) {
      return false;
    }
    preparingBacking.value = false;
    if (capture === null) {
      return false;
    }
  }
  config = wanted;
  judging = currentJudging();
  take = {
    blocks: [],
    sampleRate: capture.sampleRate,
    device: capture.label,
    startedAt: new Date(),
    start: null,
    onsets: [],
    truncated: false,
  };
  sessionStartedAt = Date.now();
  running = true;
  waitSession = null;
  pass = null;
  finishedPasses = [];
  batch(() => {
    pieceError.value = null;
    mode.value = wanted.mode;
    rangeSteps.value = inRange;
    outcomes.value = inRange.map(() => null);
    passes.value = [];
    passPlan.value = null;
    passNumber.value = 0;
    attempts.value = 0;
    retried.value = 0;
    canExport.value = true;
    countIn.value = null;
  });
  if (wanted.mode === "tempo") {
    beginPass(wanted.speed, wanted.detail, capture.context.currentTime + 0.4);
  } else {
    waitSession = new WaitModeSession(inRange, judging.options);
    batch(() => {
      currentStep.value = 0;
      phase.value = "playing";
    });
  }
  return true;
}

/**
 * Starts a pass whose count-in begins at `start` on the context's clock.
 * The count-in always clicks; the bars themselves only if asked for.
 */
function beginPass(speed: number, detail: Detail, start: number): void {
  if (capture === null || clockOffset === null || config === null) {
    return;
  }
  const context = capture.context;
  const asked = stepsFor(steps.value, bars.value, config.from, config.to, detail);
  const plan = planPass(asked, bars.value, config.from, config.to, tempoOf(config, speed));
  const downbeat = start + plan.countIn;
  const latency = latencySeconds();
  judging = currentJudging();
  const offset = clockOffset;
  const expected = plan.steps.map((step) => downbeat + step.offset + latency - offset);
  const output = context.createGain();
  output.connect(context.destination);
  for (const planned of plan.clicks) {
    if (planned.offset < 0 || config.click) {
      click(output, downbeat + planned.offset, planned.kind);
    }
  }
  const audio = backings.get(backingKey(config, speed) ?? "")?.buffer ?? null;
  let backing: AudioBufferSourceNode | null = null;
  let backingLevel: GainNode | null = null;
  if (audio !== null) {
    backing = context.createBufferSource();
    backing.buffer = audio;
    backingLevel = context.createGain();
    backingLevel.gain.value = settings.value.backingVolume;
    backing.connect(backingLevel).connect(output);
    backing.start(downbeat);
  }
  const part = config.recording ? (parts.get(partKey(config.from, config.to, speed) ?? "")?.part ?? null) : null;
  if (part !== null) {
    const playing = playRecording(output, downbeat, part);
    backing = playing.source;
    backingLevel = playing.level;
  }
  if (config.loop && config.autoSpeed) {
    // The pass after this one may be faster: have that ready as well.
    const faster = nextSpeed(speed, { steps: 1, hits: 1, meanError: null, bias: null }, DEFAULT_SPEED_RULE);
    (config.recording ? recordingPart(config.from, config.to, faster) : backingFor(config, faster)).catch(() => {});
  }
  pass = {
    speed,
    detail,
    steps: asked,
    plan,
    downbeat,
    expected,
    session: new TempoSession(
      plan.steps.map((step, i) => ({
        pitches: asked[step.index].pitches,
        legato: asked[step.index].legato,
        time: expected[i],
      })),
      judging.options,
      { tolerance: judging.tolerance },
    ),
    output,
    backing,
    backingLevel,
    latency,
    tolerance: judging.tolerance,
  };
  batch(() => {
    passPlan.value = plan;
    // A pass may ask for more of the notes than the one before did.
    rangeSteps.value = plan.steps.map((step) => asked[step.index]);
    outcomes.value = plan.steps.map(() => null);
    passNumber.value = finishedPasses.length + 1;
    passSpeed.value = speed;
    passDetail.value = detail;
    passBpm.value = Math.round(plan.bpm);
    currentStep.value = 0;
    phase.value = "countIn";
  });
}

const toMilliseconds = (seconds: number | null) => (seconds === null ? null : Math.round(seconds * 1000));

function recordPass(done: Pass): PassRecord {
  const results = done.session.results;
  const summary = summarize(results);
  const perBar = new Map<number, [hits: number, steps: number]>();
  done.plan.steps.forEach((step, i) => {
    const bar = done.steps[step.index].bar + 1;
    const entry = perBar.get(bar) ?? [0, 0];
    entry[0] += results[i]?.hit ? 1 : 0;
    entry[1]++;
    perBar.set(bar, entry);
  });
  return {
    speed: done.speed,
    bpm: Math.round(done.plan.bpm),
    steps: summary.steps,
    hits: summary.hits,
    meanError: toMilliseconds(summary.meanError),
    bias: toMilliseconds(summary.bias),
    bars: [...perBar].map(([bar, [hits, count]]) => [bar, hits, count]),
    errors: results.flatMap((result) =>
      result?.hit && result.error !== null ? [Math.round(result.error * 1000)] : [],
    ),
    streak: streaks(results.map((result) => (result === null ? null : { kind: result.hit ? "hit" : "miss" }))).best,
    ...(done.detail === "all" ? {} : { detail: done.detail }),
  };
}

/**
 * Where the pass that is going stands, as it is heard now: seconds since
 * its first bar began, negative during the count-in. Null without a pass.
 * What scrolls by on the screen goes by this.
 */
export function passSeconds(): number | null {
  if (pass === null || capture === null || !running) {
    return null;
  }
  const context = capture.context;
  // What is scheduled for a time is heard that much later.
  return context.currentTime - (context.outputLatency || 0) - pass.downbeat;
}

function finishPass(done: Pass): void {
  if (capture === null || config === null) {
    return;
  }
  const record = recordPass(done);
  finishedPasses.push(done);
  passes.value = [...passes.value, record];
  if (!config.loop) {
    finishSession();
    return;
  }
  const { speed, detail } = config.autoSpeed
    ? nextStage(done.detail, done.speed, summarize(done.session.results), DEFAULT_SPEED_RULE)
    : done;
  const proceed = () => {
    if (!running || pass !== done || capture === null) {
      return;
    }
    // The next count-in begins on a beat of this pass's grid, so that the
    // pulse carries over, and far enough ahead to be scheduled.
    const context = capture.context;
    const countInBeats = done.plan.clicks.filter((click) => click.offset < 0).length;
    const beat = done.plan.countIn / Math.max(1, countInBeats);
    const end = done.downbeat + done.plan.duration;
    const start = end + Math.max(0, Math.ceil((context.currentTime + 0.15 - end) / beat)) * beat;
    nextPassTimer = window.setTimeout(
      () => {
        if (running && pass === done) {
          beginPass(speed, detail, start);
        }
      },
      Math.max(0, (start - context.currentTime - 0.1) * 1000),
    );
  };
  if (config.recording) {
    // What plays along at the speed of the next pass may still be in the making.
    recordingPart(config.from, config.to, speed).then(proceed, proceed);
  } else if (heardTracks(config).length > 0) {
    backingFor(config, speed).then(proceed, proceed);
  } else {
    proceed();
  }
}

/** Ends tempo mode's clicks, what plays along, and judging. */
function stopRun(): void {
  window.clearTimeout(nextPassTimer);
  pass?.output.disconnect();
  try {
    pass?.backing?.stop();
  } catch {
    // It had not begun, or was over.
  }
}

/** Writes the session into the history, if there is anything to remember. */
function remember(): void {
  const opened = piece.value;
  const seconds = (Date.now() - sessionStartedAt) / 1000;
  const done = waitSession?.results.length ?? 0;
  if (opened === null || (passes.value.length === 0 && done === 0 && seconds < 15)) {
    return;
  }
  history.value = [
    ...history.value,
    {
      source: opened.id,
      name: opened.name,
      mode: mode.value,
      startedAt: sessionStartedAt,
      seconds: Math.round(seconds),
      passes: passes.value,
      steps: rangeSteps.value.length,
      done,
      retried: retried.value,
    },
  ];
  saveHistory(history.value);
}

function finishSession(): void {
  stopRun();
  running = false;
  remember();
  batch(() => {
    phase.value = "finished";
    currentStep.value = -1;
    countIn.value = null;
  });
}

/** Stops the session where it is. What was played is kept. */
export function stopPractice(): void {
  if (phase.value !== "countIn" && phase.value !== "playing") {
    return;
  }
  stopRun();
  running = false;
  remember();
  batch(() => {
    phase.value = "stopped";
    currentStep.value = -1;
    countIn.value = null;
  });
}

/** Stops and clears the session, as when another piece is opened. */
export function endPractice(): void {
  stopPractice();
  asked++;
  preparingBacking.value = false;
  waitSession = null;
  pass = null;
  finishedPasses = [];
  take = null;
  batch(() => {
    phase.value = "idle";
    rangeSteps.value = [];
    outcomes.value = [];
    passes.value = [];
    passPlan.value = null;
    passNumber.value = 0;
    currentStep.value = -1;
    canExport.value = false;
  });
}

function setOutcome(index: number, outcome: Outcome): void {
  const next = [...outcomes.value];
  next[index] = outcome;
  outcomes.value = next;
}

function onBlock(block: Float32Array, time: number): void {
  if (analyzer === null) {
    return;
  }
  const frame = analyzer.push(block);
  lastFrame = frame;
  clockOffset = time + block.length / analyzer.sampleRate - frame.time;
  if (calibrating !== null && frame.onset && frame.rmsDb >= judging.options.gateDb) {
    calibrating.attacks.push(frame.time + clockOffset);
  }
  for (const sample of block) {
    if (sample >= CLIP_LEVEL || sample <= -CLIP_LEVEL) {
      lastClipAt = performance.now();
      break;
    }
  }
  tuner.push(frame);
  if (tuningRun !== null) {
    followTuning(tuningRun, frame);
  }
  if (take !== null && (running || changes !== null || strum !== null)) {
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
    set(noiseFloorDb, Math.round(Math.min(noiseFloorDb.value ?? Infinity, smoothedDb)));
  }
  if (changes !== null) {
    countChanges(changes, frame);
  }
  if (strum !== null) {
    followStrum(strum, frame);
  }
  if (!running) {
    return;
  }
  if (waitSession !== null && !waitSession.done) {
    const result = waitSession.push(frame);
    if (result !== null) {
      batch(() => {
        setOutcome(result.index, { kind: "hit", heard: true, error: null, via: result.via });
        if (result.onsets > 1) {
          retried.value++;
        }
        currentStep.value = waitSession?.currentIndex ?? -1;
      });
      if (waitSession.done) {
        finishSession();
      }
    }
  }
  const going = pass;
  if (going !== null && !going.session.done) {
    for (const result of going.session.push(frame)) {
      setOutcome(result.index, describeTimed(result));
    }
    if (going.session.done) {
      finishPass(going);
    }
  }
}

// --- A recording to play along to --------------------------------------------

/** The recording that goes with the open piece, or null without one. */
export const recording = signal<Recording | null>(null);
/** What is being done with it that takes a while, or null. */
export const recordingBusy = signal<Message | null>(null);
export const recordingError = signal<Message | null>(null);
/** Whether a stretch of the recording is playing with clicks, to check its place by ear. */
export const auditioning = signal(false);

/** The sample rate recordings are read at while nothing is listening. */
const PLAYBACK_RATE = 48000;

/** Seconds over which a stretch of the recording fades at its end. */
const RECORDING_FADE = 0.03;

/** Bars that are played to check the place of the recording by ear. */
const AUDITION_BARS = 4;

/** The stems that are heard, mixed, and what names that mix. */
let mixed: { key: string; buffer: AudioBuffer } | null = null;

const recordingRate = () => capture?.sampleRate ?? PLAYBACK_RATE;

function mixKey(stems: readonly Stem[]): string {
  return [piece.value?.id, recordingRate(), ...stems.filter((stem) => stem.on).map((stem) => stem.id)].join("|");
}

/** Lets the page show what it was told before something long begins. */
const shown = () => new Promise((turn) => setTimeout(turn, 30));

/** Adds audio up, at whatever length the longest of it has. */
class Mixer {
  buffer: AudioBuffer | null = null;

  add(audio: AudioBuffer): void {
    if (this.buffer === null || audio.length > this.buffer.length) {
      const longer = new AudioBuffer({ numberOfChannels: 2, length: audio.length, sampleRate: audio.sampleRate });
      if (this.buffer !== null) {
        longer.copyToChannel(this.buffer.getChannelData(0), 0);
        longer.copyToChannel(this.buffer.getChannelData(1), 1);
      }
      this.buffer = longer;
    }
    for (let channel = 0; channel < 2; channel++) {
      const into = this.buffer.getChannelData(channel);
      const from = audio.getChannelData(Math.min(channel, audio.numberOfChannels - 1));
      for (let i = 0; i < from.length; i++) {
        into[i] += from[i];
      }
    }
  }
}

async function decodeAudio(data: Blob): Promise<AudioBuffer> {
  return new OfflineAudioContext(2, 1, recordingRate()).decodeAudioData(await data.arrayBuffer());
}

/** Reads what is kept of the recording of a piece. */
async function loadRecording(id: string): Promise<void> {
  const stored = await listAudio(id);
  if (piece.value?.id !== id) {
    return;
  }
  const kept = readKept(id);
  const names = stemNames(stored.map((one) => one.name));
  recording.value =
    stored.length === 0
      ? null
      : {
          stems: stored.map((one, i) => ({ id: one.id, name: names[i], on: !kept.off.includes(one.id) })),
          placement: kept.placement,
        };
}

function keepRecording(next: Recording | null): void {
  recording.value = next;
  if (piece.value !== null) {
    writeKept(piece.value.id, next);
  }
}

/** The stems that are switched on, mixed; made now unless it is there. */
async function recordingMix(): Promise<AudioBuffer | null> {
  const opened = piece.value;
  const current = recording.value;
  if (opened === null || current === null) {
    return null;
  }
  const key = mixKey(current.stems);
  if (mixed?.key === key) {
    return mixed.buffer;
  }
  const on = new Set(current.stems.filter((stem) => stem.on).map((stem) => stem.id));
  const mixer = new Mixer();
  for (const one of await listAudio(opened.id)) {
    if (on.has(one.id)) {
      mixer.add(await decodeAudio(one.data));
    }
  }
  if (mixer.buffer !== null) {
    mixed = { key, buffer: mixer.buffer };
  }
  return mixer.buffer;
}

/**
 * Looks for the score in the recording: in all of its stems together, also
 * those that are switched off, as the more there is to hear the surer it is.
 */
async function placeRecording(all: AudioBuffer | null): Promise<void> {
  const opened = piece.value;
  const current = recording.value;
  const written = score.value;
  if (opened === null || current === null || written === null) {
    return;
  }
  recordingBusy.value = { key: "recording.placing" };
  await shown();
  let audio = all;
  if (audio === null) {
    const mixer = new Mixer();
    for (const one of await listAudio(opened.id)) {
      mixer.add(await decodeAudio(one.data));
    }
    audio = mixer.buffer;
  }
  if (audio === null || piece.value !== opened) {
    return;
  }
  const left = audio.getChannelData(0);
  const right = audio.getChannelData(1);
  const mono = new Float32Array(audio.length);
  for (let i = 0; i < mono.length; i++) {
    mono[i] = (left[i] + right[i]) / 2;
  }
  const found = align(mono, audio.sampleRate, writtenNotes(written, trackIndex.value), scoreTempo());
  if (found === null) {
    recordingError.value = { key: "recording.notPlaced" };
  }
  keepRecording({ ...current, placement: found === null ? null : { ...found, byHand: false } });
}

/**
 * Takes audio for the open piece: files of audio, or ZIP archives of them.
 * Each is kept as a stem, and the score is looked for in all of them
 * together. Returns whether anything was added.
 */
export async function addRecording(files: readonly File[]): Promise<boolean> {
  const opened = piece.value;
  if (opened === null || recordingBusy.value !== null) {
    return false;
  }
  stopAudition();
  recordingError.value = null;
  recordingBusy.value = { key: "recording.reading" };
  let added = 0;
  try {
    const offered = await audioAmong(files);
    if (offered.length === 0) {
      recordingError.value = { key: "recording.noAudio" };
      return false;
    }
    // Every stem there was before is heard again along with the new ones.
    const mixer = new Mixer();
    const before = await listAudio(opened.id);
    for (const one of before) {
      mixer.add(await decodeAudio(one.data));
    }
    for (const one of offered) {
      const data = await one.data();
      let audio: AudioBuffer;
      try {
        audio = await decodeAudio(data);
      } catch (error) {
        recordingError.value = { key: "recording.unreadable", params: { name: one.name, reason: reasonOf(error) } };
        continue;
      }
      await addAudio(opened.id, one.name.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, ""), data);
      mixer.add(audio);
      added++;
    }
    if (added === 0 || piece.value !== opened) {
      return false;
    }
    const kept = readKept(opened.id);
    const stored = await listAudio(opened.id);
    const names = stemNames(stored.map((one) => one.name));
    const stems = stored.map((one, i) => ({ id: one.id, name: names[i], on: !kept.off.includes(one.id) }));
    recording.value = { stems, placement: null };
    if (mixer.buffer !== null && stems.every((stem) => stem.on)) {
      mixed = { key: mixKey(stems), buffer: mixer.buffer };
    }
    await placeRecording(mixer.buffer);
    return true;
  } catch (error) {
    recordingError.value = { key: "recording.failed", params: { reason: reasonOf(error) } };
    return added > 0;
  } finally {
    recordingBusy.value = null;
  }
}

/** Looks for the score in the recording once more, as after choosing another track. */
export async function findRecording(): Promise<void> {
  if (recordingBusy.value !== null || recording.value === null) {
    return;
  }
  stopAudition();
  recordingError.value = null;
  try {
    await placeRecording(null);
  } catch (error) {
    recordingError.value = { key: "recording.failed", params: { reason: reasonOf(error) } };
  } finally {
    recordingBusy.value = null;
  }
}

/** Sets by hand where in the recording the first bar begins, in seconds. */
export function setRecordingOffset(offset: number): void {
  const current = recording.value;
  if (current === null || !Number.isFinite(offset)) {
    return;
  }
  stopAudition();
  const placed = current.placement ?? { bpm: scoreTempo(), offset: 0, drift: 0, standsOut: 0, byHand: true };
  keepRecording({ ...current, placement: { ...placed, offset, byHand: true } });
}

/** Switches a stem of the recording on or off. */
export function toggleStem(id: string): void {
  const current = recording.value;
  if (current === null) {
    return;
  }
  stopAudition();
  keepRecording({
    ...current,
    stems: current.stems.map((stem) => (stem.id === id ? { ...stem, on: !stem.on } : stem)),
  });
}

/** Removes the recording of the open piece, audio and all. */
export async function removeRecording(): Promise<void> {
  const opened = piece.value;
  if (opened === null) {
    return;
  }
  stopPractice();
  stopAudition();
  mixed = null;
  keepRecording(null);
  await removeAudio(opened.id);
}

/** Whether a session can have the recording play along. */
function recordingReady(): boolean {
  const current = recording.value;
  return current !== null && current.placement !== null && current.stems.some((stem) => stem.on);
}

/** The recording for a pass, made ready: at another speed than its own it is audio of its own. */
interface RecordingPart {
  buffer: AudioBuffer;
  /** Seconds after the first bar of the pass at which it sets in. */
  delay: number;
  /** Seconds into `buffer` at which to begin, and how many to play. */
  from: number;
  length: number;
}

/** A part that is made ready or being made, and what it is once it is there. */
interface ReadyPart {
  made: Promise<RecordingPart | null>;
  part: RecordingPart | null;
}

/** The parts made ready lately, the one used last at the end. */
const parts = new Map<string, ReadyPart>();

/** How many parts are kept, and seconds of audio that is stretched at a time. */
const MAX_PARTS = 3;
const STRETCH_STEP = 1;

/** What names the recording for bars `from` to `to` at `speed`, or null if there is none to play. */
function partKey(from: number, to: number, speed: number): string | null {
  const current = recording.value;
  const placed = current?.placement;
  if (current == null || placed == null) {
    return null;
  }
  return [mixKey(current.stems), placed.bpm, placed.offset, from, to, speed].join("|");
}

/**
 * Makes the recording ready for bars `from` to `to` at `speed` percent of
 * its own tempo, unless it is. At full speed that is the mix itself; at any
 * other, the bars are stretched in time, which keeps their pitch.
 */
function recordingPart(from: number, to: number, speed: number): Promise<RecordingPart | null> {
  const key = partKey(from, to, speed);
  if (key === null) {
    return Promise.resolve(null);
  }
  const known = parts.get(key);
  if (known !== undefined) {
    parts.delete(key);
    parts.set(key, known);
    return known.made;
  }
  const make = async (): Promise<RecordingPart | null> => {
    const mix = await recordingMix();
    const placed = recording.value?.placement;
    const bar = bars.value[from];
    if (mix === null || placed == null || bar === undefined) {
      return null;
    }
    // How long the bars take in the recording, whatever the speed of the pass.
    const seconds = planPass([], bars.value, from, to, placed.bpm).duration;
    const part = segmentOf(placed, bar.tick / TICKS_PER_QUARTER, seconds, mix.duration);
    if (part.length <= 0) {
      return null;
    }
    if (speed === 100) {
      return { buffer: mix, ...part };
    }
    const factor = 100 / speed;
    const rate = mix.sampleRate;
    const first = Math.round(part.from * rate);
    const count = Math.round(part.length * rate);
    const stretching = new Stretch(
      [mix.getChannelData(0).subarray(first, first + count), mix.getChannelData(1).subarray(first, first + count)],
      rate,
      factor,
    );
    while (!stretching.step(STRETCH_STEP, rate)) {
      await new Promise((turn) => setTimeout(turn, 0));
    }
    const buffer = new AudioBuffer({ numberOfChannels: 2, length: Math.max(1, stretching.output[0].length), sampleRate: rate });
    buffer.copyToChannel(stretching.output[0] as Float32Array<ArrayBuffer>, 0);
    buffer.copyToChannel(stretching.output[1] as Float32Array<ArrayBuffer>, 1);
    return { buffer, delay: part.delay * factor, from: 0, length: buffer.duration };
  };
  const entry: ReadyPart = { made: make(), part: null };
  parts.set(key, entry);
  entry.made.then(
    (part) => {
      entry.part = part;
    },
    () => {
      if (parts.get(key) === entry) {
        parts.delete(key);
      }
    },
  );
  while (parts.size > MAX_PARTS) {
    parts.delete(parts.keys().next().value as string);
  }
  return entry.made;
}

/**
 * Plays a part of the recording, the bars it is for beginning at `when` on
 * the clock of `output`. Returns what plays.
 */
function playRecording(
  output: AudioNode,
  when: number,
  part: RecordingPart,
): { source: AudioBufferSourceNode; level: GainNode } {
  const context = output.context;
  const source = context.createBufferSource();
  source.buffer = part.buffer;
  const fade = context.createGain();
  const ends = when + part.delay + part.length;
  fade.gain.setValueAtTime(1, Math.max(when, ends - RECORDING_FADE));
  fade.gain.linearRampToValueAtTime(0, ends);
  const level = context.createGain();
  level.gain.value = settings.value.backingVolume;
  source.connect(fade).connect(level).connect(output);
  source.start(when + part.delay, part.from, part.length);
  return { source, level };
}

/** What a check by ear plays through, and what ends it. */
let audition: { context: AudioContext; own: boolean; output: GainNode; timer: number } | null = null;

/** Ends the check by ear. */
export function stopAudition(): void {
  if (audition === null) {
    return;
  }
  window.clearTimeout(audition.timer);
  audition.output.disconnect();
  if (audition.own) {
    void audition.context.close();
  }
  audition = null;
  auditioning.value = false;
}

/**
 * Plays a few bars of the recording from bar `from`, with a click on every
 * beat where the score has it. If the clicks fall on the beat of the music,
 * the recording is in its place.
 */
export async function auditionRecording(from: number): Promise<void> {
  stopAudition();
  if (running || recordingBusy.value !== null || !recordingReady()) {
    return;
  }
  recordingError.value = null;
  recordingBusy.value = { key: "practice.preparingBacking" };
  const to = Math.min(bars.value.length - 1, from + AUDITION_BARS - 1);
  let part: RecordingPart | null;
  try {
    await shown();
    // At its own speed, whatever the pass is set to: it is the place that is checked.
    part = await recordingPart(from, to, 100);
  } catch (error) {
    recordingError.value = { key: "recording.failed", params: { reason: reasonOf(error) } };
    return;
  } finally {
    recordingBusy.value = null;
  }
  const placed = recording.value?.placement;
  if (placed == null || running) {
    return;
  }
  const own = capture === null;
  const context = capture?.context ?? new AudioContext({ sampleRate: PLAYBACK_RATE });
  await context.resume();
  const plan = planPass([], bars.value, from, to, placed.bpm);
  const output = context.createGain();
  output.connect(context.destination);
  const begins = context.currentTime + 0.2;
  for (const planned of plan.clicks) {
    if (planned.offset >= 0) {
      click(output, begins + planned.offset, planned.kind);
    }
  }
  if (part !== null) {
    playRecording(output, begins, part);
  }
  audition = {
    context,
    own,
    output,
    timer: window.setTimeout(stopAudition, (plan.duration + 0.4) * 1000),
  };
  auditioning.value = true;
}

// --- Counting chord changes --------------------------------------------------

/** How changes between two chords are to be counted. */
export interface ChangesConfig {
  /** The names of the two chords. */
  chords: [string, string];
  /** How long to count for, in seconds. */
  seconds: number;
  /** Whether every note of a chord has to sound for a strum to count. */
  strict: boolean;
}

export type ChangesPhase = "idle" | "ready" | "counting" | "finished" | "stopped";

export const changesPhase = signal<ChangesPhase>("idle");
/** How the run that is going, or the one that ended last, was set up. */
export const changesRun = signal<ChangesConfig | null>(null);
export const changesCount = signal(0);
/** The chord that is due, or null before the first strum. */
export const changesDue = signal<0 | 1 | null>(null);
/** Seconds left of the countdown or of the run, rounded up. */
export const changesLeft = signal(0);
/** How much of the run is over, from 0 to 1. */
export const changesShare = signal(0);

/** Seconds of countdown before the counting begins, with a click each. */
const COUNTDOWN = 3;

/**
 * Seconds before the counting begins from which strums are listened to. A
 * strum a moment early is counted, and the counter knows how loud the
 * playing is.
 */
const CHANGES_LEAD = 0.3;

/** One run of counting changes. */
interface ChangesGoing {
  config: ChangesConfig;
  counter: ChangeCounter;
  /** Frame times at which the counting begins and ends. */
  begins: number;
  ends: number;
  /** What the clicks play into; cut off to silence them. */
  output: GainNode;
  startedAt: number;
}

let changes: ChangesGoing | null = null;
/** The run that ended last, for the exported sample. */
let lastChanges: ChangesGoing | null = null;

/** Starts counting changes after a countdown. Returns false if it could not. */
export async function startChanges(wanted: ChangesConfig): Promise<boolean> {
  const [first, second] = wanted.chords.map(findChord);
  if (first === undefined || second === undefined || first === second) {
    return false;
  }
  endPractice();
  endChanges();
  endTimed();
  endStrum();
  endTuning();
  if (!(await listen()) || capture === null || !(await clockReady()) || clockOffset === null) {
    return false;
  }
  const context = capture.context;
  judging = currentJudging();
  take = {
    blocks: [],
    sampleRate: capture.sampleRate,
    device: capture.label,
    startedAt: new Date(),
    start: null,
    onsets: [],
    truncated: false,
  };
  const output = context.createGain();
  output.connect(context.destination);
  const firstClick = context.currentTime + 0.3;
  for (let i = 0; i < COUNTDOWN; i++) {
    click(output, firstClick + i, "beat");
  }
  const go = firstClick + COUNTDOWN;
  click(output, go, "accent");
  click(output, go + wanted.seconds, "accent");
  click(output, go + wanted.seconds + 0.2, "accent");
  const begins = go - clockOffset;
  changes = {
    config: wanted,
    counter: new ChangeCounter(
      chordVoicings(first).map((pitches) => ({ pitches })),
      chordVoicings(second).map((pitches) => ({ pitches })),
      judging.options,
      { strict: wanted.strict },
    ),
    begins,
    ends: begins + wanted.seconds,
    output,
    startedAt: Date.now(),
  };
  lastChanges = changes;
  batch(() => {
    changesRun.value = wanted;
    changesPhase.value = "ready";
    changesCount.value = 0;
    changesDue.value = null;
    changesLeft.value = COUNTDOWN;
    changesShare.value = 0;
    canExport.value = true;
  });
  return true;
}

function countChanges(going: ChangesGoing, frame: Frame): void {
  if (frame.time >= going.ends) {
    closeChanges(going, true);
    return;
  }
  if (frame.time < going.begins - CHANGES_LEAD) {
    return;
  }
  if (going.counter.push(frame)?.counted) {
    batch(() => {
      changesCount.value = going.counter.count;
      changesDue.value = going.counter.due;
    });
  }
}

/** Ends a run and writes it into the history if it came to anything. */
function closeChanges(going: ChangesGoing, finished: boolean): void {
  changes = null;
  if (!finished) {
    going.output.disconnect();
  }
  const seconds = (Date.now() - going.startedAt) / 1000;
  if (finished || going.counter.count > 0 || seconds >= 15) {
    const { chords } = going.config;
    history.value = [
      ...history.value,
      {
        source: changesSource(chords),
        name: `${chords[0]} ↔ ${chords[1]}`,
        mode: "changes",
        startedAt: going.startedAt,
        seconds: Math.round(seconds),
        chords,
        count: going.counter.count,
        planned: going.config.seconds,
        finished,
        strict: going.counter.strict,
      },
    ];
    saveHistory(history.value);
  }
  batch(() => {
    changesPhase.value = finished ? "finished" : "stopped";
    changesCount.value = going.counter.count;
    changesLeft.value = 0;
  });
}

/** Stops the run where it is. What was counted is kept. */
export function stopChanges(): void {
  if (changes !== null) {
    closeChanges(changes, false);
  }
}

/** Stops and clears the run, as when the screen is left. */
export function endChanges(): void {
  stopChanges();
  if (lastChanges !== null) {
    lastChanges = null;
    take = null;
    canExport.value = false;
  }
  batch(() => {
    changesPhase.value = "idle";
    changesCount.value = 0;
    changesDue.value = null;
  });
}

// --- Strumming a pattern -----------------------------------------------------

/** A pattern to strum along with the metronome, and how fast and how long. */
export interface StrumConfig {
  /** The pattern as it is written, and the beats of its bar. */
  pattern: string;
  beats: number;
  bpm: number;
  /** Bars to strum. */
  bars: number;
}

export type StrumPhase = "idle" | "ready" | "strumming" | "finished" | "stopped";

export const strumPhase = signal<StrumPhase>("idle");
/** How the run that is going, or the one that ended last, was set up. */
export const strumRun = signal<StrumConfig | null>(null);
/**
 * The place of the bar that is due, counted from zero; during the count-in
 * the beats left of it as a negative number; null when nothing runs.
 */
export const strumPlace = signal<number | null>(null);
/** For each place of the bar, how the latest stroke there went; null where none was decided. */
export const strumMarks = signal<(boolean | null)[]>([]);
/** Strokes decided so far, those on time, and strums too many. */
export const strumCount = signal({ strokes: 0, hits: 0, extras: 0 });
/** How much of the run is over, from 0 to 1. */
export const strumShare = signal(0);

/** One run of strumming. */
interface StrumGoing {
  config: StrumConfig;
  pattern: StrumPattern;
  detector: StrumDetector;
  judge: StrumJudge;
  /** Every strum heard, on the clock of the frames. */
  heard: number[];
  /** Frame times at which the first bar begins and the last one ends. */
  begins: number;
  ends: number;
  /** The last place, counted over all bars, whose mark of the bar before was taken away. */
  cleared: number;
  output: GainNode;
  startedAt: number;
}

let strum: StrumGoing | null = null;
/** The run that ended last, for the exported sample. */
let lastStrum: StrumGoing | null = null;

/** Starts a run after a bar of count-in. Returns false if it could not. */
export async function startStrum(wanted: StrumConfig): Promise<boolean> {
  const pattern = readPattern(wanted.pattern, wanted.beats);
  if (pattern === undefined) {
    return false;
  }
  endPractice();
  endChanges();
  endTimed();
  endStrum();
  endTuning();
  if (!(await listen()) || capture === null || !(await clockReady()) || clockOffset === null) {
    return false;
  }
  const context = capture.context;
  judging = currentJudging();
  take = {
    blocks: [],
    sampleRate: capture.sampleRate,
    device: capture.label,
    startedAt: new Date(),
    start: null,
    onsets: [],
    truncated: false,
  };
  const beat = 60 / wanted.bpm;
  const output = context.createGain();
  output.connect(context.destination);
  // A bar of count-in, then a click to every beat, the first of a bar marked.
  const first = context.currentTime + 0.3;
  for (let i = 0; i < (wanted.bars + 1) * wanted.beats; i++) {
    click(output, first + i * beat, beatKind(i, wanted.beats));
  }
  const go = first + wanted.beats * beat;
  // What is strummed on a click is heard this much after the click was due.
  const begins = go + latencySeconds() - clockOffset;
  const ends = begins + wanted.bars * wanted.beats * beat;
  strum = {
    config: wanted,
    pattern,
    detector: new StrumDetector(),
    judge: new StrumJudge(layOut(pattern, wanted.bpm, wanted.bars, begins), STRUM_TOLERANCE),
    heard: [],
    begins,
    ends,
    cleared: -1,
    output,
    startedAt: Date.now(),
  };
  lastStrum = strum;
  batch(() => {
    strumRun.value = wanted;
    strumPhase.value = "ready";
    strumPlace.value = -wanted.beats;
    strumMarks.value = pattern.strokes.map(() => null);
    strumCount.value = { strokes: 0, hits: 0, extras: 0 };
    strumShare.value = 0;
    canExport.value = true;
  });
  return true;
}

function followStrum(going: StrumGoing, frame: Frame): void {
  const { config, pattern, judge } = going;
  const beat = 60 / config.bpm;
  const each = beat * (pattern.beats / pattern.strokes.length);
  const began = going.detector.push(frame);
  // Strums before the first bar are the player finding the beat, and one
  // on the beat after the last bar is the player coming to rest.
  if (began !== null && began >= going.begins - STRUM_TOLERANCE && began < going.ends - each / 2) {
    going.heard.push(began);
    judge.strum(began);
  }
  // A strum is told a little after it began: a stroke is decided as much later.
  const decided = judge.advance(frame.time - going.detector.lag);
  const since = frame.time - going.begins;
  batch(() => {
    if (since < 0) {
      set(strumPlace, -Math.ceil(-since / beat));
    } else {
      set(strumPhase, "strumming");
      set(strumPlace, Math.min(config.bars * pattern.strokes.length - 1, Math.floor(since / each)) % pattern.strokes.length);
      set(strumShare, Math.min(1, since / (going.ends - going.begins)));
    }
    // A place shows how it went until it comes up again in the next bar.
    const coming = Math.min(config.bars * pattern.strokes.length - 1, Math.round(since / each));
    if (coming > going.cleared) {
      const marks = [...strumMarks.value];
      while (going.cleared < coming) {
        marks[++going.cleared % pattern.strokes.length] = null;
      }
      strumMarks.value = marks;
    }
    if (decided.length > 0 || judge.extras.length !== strumCount.value.extras) {
      const marks = [...strumMarks.value];
      for (const result of decided) {
        marks[result.place % pattern.strokes.length] = result.hit;
      }
      // A strum where the hand was to pass over the strings shows there.
      for (const time of judge.extras.slice(strumCount.value.extras)) {
        const place = Math.round((time - going.begins) / each);
        if (place >= 0 && pattern.strokes[place % pattern.strokes.length] === "-") {
          marks[place % pattern.strokes.length] = false;
        }
      }
      strumMarks.value = marks;
      strumCount.value = {
        strokes: judge.results.length,
        hits: judge.results.filter((result) => result.hit).length,
        extras: judge.extras.length,
      };
    }
  });
  if (frame.time >= going.ends + STRUM_TOLERANCE && judge.done) {
    closeStrum(going, true);
  }
}

/** Ends a run and writes it into the history if it came to anything. */
function closeStrum(going: StrumGoing, finished: boolean): void {
  strum = null;
  if (!finished) {
    going.output.disconnect();
  }
  const { config, judge } = going;
  const hits = judge.results.filter((result) => result.hit);
  const seconds = (Date.now() - going.startedAt) / 1000;
  if (finished || seconds >= 15) {
    history.value = [
      ...history.value,
      {
        source: strumSource(config.pattern, config.beats),
        name: config.pattern,
        mode: "strum",
        startedAt: going.startedAt,
        seconds: Math.round(seconds),
        pattern: config.pattern,
        beats: config.beats,
        bpm: config.bpm,
        strokes: judge.results.length,
        hits: hits.length,
        extras: judge.extras.length,
        bias:
          hits.length === 0
            ? null
            : Math.round((hits.reduce((sum, result) => sum + (result.error ?? 0), 0) / hits.length) * 1000),
        finished,
      },
    ];
    saveHistory(history.value);
  }
  batch(() => {
    strumPhase.value = finished ? "finished" : "stopped";
    strumPlace.value = null;
    strumShare.value = finished ? 1 : strumShare.value;
  });
}

/** Stops the run where it is. */
export function stopStrum(): void {
  if (strum !== null) {
    closeStrum(strum, false);
  }
}

/** Stops and clears the run, as when the screen is left. */
export function endStrum(): void {
  stopStrum();
  if (lastStrum !== null) {
    lastStrum = null;
    take = null;
    canExport.value = false;
  }
  batch(() => {
    strumPhase.value = "idle";
    strumPlace.value = null;
    strumCount.value = { strokes: 0, hits: 0, extras: 0 };
  });
}

// --- Tuning the guitar -------------------------------------------------------

export type TuningPhase = "idle" | "tuning" | "finished" | "stopped";

export const tuningPhase = signal<TuningPhase>("idle");
/** For each string, the sixth first, whether it was found in tune. */
export const tunedStrings = signal<boolean[]>([]);

interface TuningGoing {
  check: TuningCheck;
  startedAt: number;
}

let tuningRun: TuningGoing | null = null;

/**
 * Begins to follow the guitar being tuned, until every string was heard
 * within `cents` of its pitch. Returns false if it could not listen.
 */
export async function startTuning(cents: number): Promise<boolean> {
  endPractice();
  endChanges();
  endTimed();
  endStrum();
  endTuning();
  if (!(await listen())) {
    return false;
  }
  lockTuner(null);
  tuningRun = { check: new TuningCheck(cents), startedAt: Date.now() };
  batch(() => {
    tuningPhase.value = "tuning";
    tunedStrings.value = [...tuningRun!.check.tuned];
  });
  return true;
}

function followTuning(going: TuningGoing, frame: Frame): void {
  if (going.check.push(frame.time, tuner.read(frame.time)) === null) {
    return;
  }
  tunedStrings.value = [...going.check.tuned];
  if (going.check.done) {
    closeTuning(going, true);
  }
}

function closeTuning(going: TuningGoing, finished: boolean): void {
  tuningRun = null;
  const tuned = going.check.tuned.filter((one) => one).length;
  if (finished || tuned > 0) {
    history.value = [
      ...history.value,
      {
        source: TUNING_SOURCE,
        name: "",
        mode: "tuning",
        startedAt: going.startedAt,
        seconds: Math.round((Date.now() - going.startedAt) / 1000),
        cents: going.check.cents,
        tuned,
        finished,
      },
    ];
    saveHistory(history.value);
  }
  tuningPhase.value = finished ? "finished" : "stopped";
}

/** Stops following the tuning where it is. */
export function stopTuning(): void {
  if (tuningRun !== null) {
    closeTuning(tuningRun, false);
  }
}

/** Stops and clears it, as when the screen is left. */
export function endTuning(): void {
  stopTuning();
  batch(() => {
    tuningPhase.value = "idle";
    tunedStrings.value = [];
  });
}

// --- Timed practice ----------------------------------------------------------

/**
 * Practice that is not judged, such as strumming along with a song: the
 * time is kept and remembered, and a metronome clicks along if wanted.
 */
export interface TimedConfig {
  /** The item of a routine that the time goes to. */
  item: string;
  /** What the item is called, for the record. */
  name: string;
  seconds: number;
  /** Beats a minute of the metronome, or null for none. */
  bpm: number | null;
  /** Beats to a bar of the metronome. */
  beats: number;
}

export type TimedPhase = "idle" | "running" | "finished" | "stopped";

export const timedPhase = signal<TimedPhase>("idle");
/** How the time that is running, or that ended last, was set up. */
export const timedRun = signal<TimedConfig | null>(null);
/** Seconds left, rounded up, and how much of the time is over, from 0 to 1. */
export const timedLeft = signal(0);
export const timedShare = signal(0);
/** Seconds that the time which ended last came to. */
export const timedSeconds = signal(0);

interface TimedGoing {
  config: TimedConfig;
  startedAt: number;
  /** What the clicks at the end play into; cut off to silence them. */
  output: GainNode;
  /** Ends the time, also while the page is hidden and draws nothing. */
  timer: number;
}

let timed: TimedGoing | null = null;

/** Seconds below which time that was stopped is not remembered. */
export const SHORTEST_TIMED = 15;

/** Starts the time on an item of a routine. */
export function startTimed(wanted: TimedConfig): void {
  endPractice();
  endChanges();
  endTimed();
  endStrum();
  endTuning();
  const context = toolsContext();
  void context.resume();
  const output = context.createGain();
  output.connect(context.destination);
  // On the clock of the audio, the end is heard on time whatever the page does.
  const ends = context.currentTime + wanted.seconds;
  for (let i = 0; i < 3; i++) {
    click(output, ends + i * 0.2, "accent");
  }
  if (wanted.bpm !== null) {
    startMetronome(wanted.bpm, wanted.beats);
  }
  const going: TimedGoing = {
    config: wanted,
    startedAt: Date.now(),
    output,
    timer: window.setTimeout(() => closeTimed(going, true), wanted.seconds * 1000),
  };
  timed = going;
  batch(() => {
    timedRun.value = wanted;
    timedPhase.value = "running";
    timedLeft.value = wanted.seconds;
    timedShare.value = 0;
  });
}

/** Ends the time and writes it into the history if it came to anything. */
function closeTimed(going: TimedGoing, finished: boolean): void {
  if (timed !== going) {
    return;
  }
  timed = null;
  window.clearTimeout(going.timer);
  if (!finished) {
    going.output.disconnect();
  }
  if (going.config.bpm !== null) {
    stopMetronome();
  }
  const { item, name, seconds: planned } = going.config;
  const seconds = finished ? planned : Math.min(planned, Math.round((Date.now() - going.startedAt) / 1000));
  if (finished || seconds >= SHORTEST_TIMED) {
    history.value = [
      ...history.value,
      { source: timedSource(item), name, mode: "timed", startedAt: going.startedAt, seconds, planned, finished },
    ];
    saveHistory(history.value);
  }
  batch(() => {
    timedPhase.value = finished ? "finished" : "stopped";
    timedLeft.value = 0;
    timedSeconds.value = seconds;
  });
}

/** Stops the time where it is. What was practised is kept. */
export function stopTimed(): void {
  if (timed !== null) {
    closeTimed(timed, false);
  }
}

/** Stops and clears the time, as when the screen is left. */
export function endTimed(): void {
  stopTimed();
  batch(() => {
    timedPhase.value = "idle";
    timedRun.value = null;
  });
}

// --- Latency -----------------------------------------------------------------

/** A measurement of latency in progress. */
let calibrating: { clicks: number[]; attacks: number[] } | null = null;

export const calibrationRunning = signal(false);
/** What the latest measurement of latency came to, for the player. */
export const calibrationNote = signal<Message | null>(null);

/**
 * Measures the latency with eight clicks. Through speakers the microphone
 * hears the clicks themselves; with headphones the player plucks along.
 */
export async function calibrate(): Promise<void> {
  if (calibrating !== null || phase.value === "countIn" || phase.value === "playing" || changes !== null) {
    return;
  }
  if (!(await listen()) || capture === null || !(await clockReady())) {
    return;
  }
  const context = capture.context;
  const first = context.currentTime + 1;
  const clicks = Array.from({ length: 8 }, (_, i) => first + i * 0.6);
  const measuring = { clicks, attacks: [] as number[] };
  calibrating = measuring;
  judging = currentJudging();
  for (const time of clicks) {
    playClick(context.destination, time, "cue");
  }
  batch(() => {
    calibrationRunning.value = true;
    calibrationNote.value = { key: "latency.measuring" };
  });
  await new Promise((done) => setTimeout(done, (1 + 8 * 0.6 + 0.3) * 1000));
  calibrationRunning.value = false;
  if (calibrating !== measuring) {
    calibrationNote.value = null;
    return;
  }
  calibrating = null;
  const measured = measureLatency(clicks, measuring.attacks);
  if (measured === null) {
    calibrationNote.value = { key: "latency.tooFew" };
    return;
  }
  const latency = Math.round(measured.latency * 1000);
  updateSettings({ latencyMs: latency });
  calibrationNote.value = {
    key: measured.spread <= 0.03 ? "latency.measured" : "latency.measuredUneven",
    params: { latency, heard: measured.heard, spread: Math.round(measured.spread * 1000) },
  };
}

// --- Metronome ---------------------------------------------------------------

/**
 * The audio context of the tools, apart from the one that listens: they
 * sound whether or not the microphone is open.
 */
let tools: AudioContext | null = null;

function toolsContext(): AudioContext {
  tools ??= new AudioContext({ latencyHint: "interactive" });
  return tools;
}

/** The metronome of the tools. */
let metronome: Metronome | null = null;

export const metronomeRunning = signal(false);
/** The beat that is sounding, counted from zero, and whether it just began. */
export const metronomeBeat = signal(-1);
export const metronomeTick = signal(false);

export function startMetronome(bpm: number, beatsPerBar: number): void {
  metronome ??= new Metronome(toolsContext(), () => settings.value.clickSound);
  metronome.start(bpm, beatsPerBar);
  metronomeRunning.value = true;
}

export function stopMetronome(): void {
  metronome?.stop();
  batch(() => {
    metronomeRunning.value = false;
    metronomeBeat.value = -1;
    metronomeTick.value = false;
  });
}

// --- Keeping the screen up to date -------------------------------------------

/** Shows where a running pass is: the count-in, or the step that is due. */
function followPass(going: Pass): void {
  if (capture === null || going.session.done) {
    return;
  }
  const context = capture.context;
  // What is heard now was scheduled this long ago.
  const position = context.currentTime - (context.outputLatency || 0) - going.downbeat;
  if (position < 0) {
    const left = going.plan.clicks.filter((click) => click.offset < 0 && click.offset > position).length;
    batch(() => {
      set(phase, "countIn");
      set(countIn, left + 1);
      set(currentStep, 0);
    });
    return;
  }
  let due = 0;
  while (due + 1 < going.plan.steps.length && going.plan.steps[due + 1].offset <= position + 0.03) {
    due++;
  }
  batch(() => {
    set(phase, "playing");
    set(countIn, null);
    set(currentStep, due);
  });
}

function tick(): void {
  requestAnimationFrame(tick);
  if (metronome !== null && metronomeRunning.value) {
    set(metronomeBeat, metronome.beatNow());
    set(metronomeTick, metronome.sinceBeat() < 0.1);
  }
  if (timed !== null) {
    const { config, startedAt } = timed;
    const elapsed = (Date.now() - startedAt) / 1000;
    batch(() => {
      set(timedLeft, Math.max(0, Math.ceil(config.seconds - elapsed)));
      set(timedShare, Math.min(1, elapsed / config.seconds));
    });
  }
  const frame = lastFrame;
  if (frame === null) {
    return;
  }
  set(levelDb, Math.round(frame.rmsDb));
  set(clipped, performance.now() - lastClipAt < 2000);
  const reading = tuner.read(frame.time);
  const shown = tuning.value;
  const cents = reading === null ? 0 : Math.round(reading.cents);
  if (reading === null ? shown !== null : shown?.string !== reading.string || shown.cents !== cents) {
    tuning.value = reading === null ? null : { string: reading.string, cents };
  }
  const pitch = frame.pitch;
  set(
    heardNote,
    pitch !== null && pitch.clarity >= judging.options.minClarity ? midiToName(Math.round(pitch.midi)) : "",
  );
  if (running && waitSession !== null) {
    set(attempts, waitSession.currentOnsets);
  }
  if (running && pass !== null) {
    followPass(pass);
  }
  const going = changes;
  if (going !== null) {
    const counting = frame.time >= going.begins;
    batch(() => {
      set(changesPhase, counting ? "counting" : "ready");
      set(changesLeft, Math.max(0, Math.ceil((counting ? going.ends : going.begins) - frame.time)));
      set(changesShare, counting ? Math.min(1, (frame.time - going.begins) / going.config.seconds) : 0);
    });
  }
}

if (typeof requestAnimationFrame === "function") {
  requestAnimationFrame(tick);
}

// --- Exporting a sample ------------------------------------------------------

const round = (value: number, digits: number) => Number(value.toFixed(digits));

/**
 * Describes the session. Times ending in `Seconds` that are not durations
 * count from the start of the recording, so that they can be laid over the
 * exported audio.
 */
function buildReport(recorded: Take, note: string) {
  const start = recorded.start ?? 0;
  const samples = recorded.blocks.reduce((sum, block) => sum + block.length, 0);
  const describe = (list: Step[]) =>
    list.map((step, index) => ({ index, label: step.label, pitches: step.pitches, legato: step.legato }));
  const common = {
    source: lastChanges === null ? (piece.value?.id ?? "") : changesSource(lastChanges.config.chords),
    note,
    startedAt: recorded.startedAt.toISOString(),
    device: recorded.device,
    sampleRate: recorded.sampleRate,
    recordedSeconds: round(samples / recorded.sampleRate, 3),
    truncated: recorded.truncated,
    noiseFloorDb: noiseFloorDb.value,
    strictness: settings.value.strictness,
    options: judging.options,
    onsetsSeconds: recorded.onsets.map((time) => round(time, 3)),
    steps: describe(rangeSteps.value),
  };
  if (lastStrum !== null) {
    const { config: run, judge, heard, begins, ends } = lastStrum;
    return {
      ...common,
      source: strumSource(run.pattern, run.beats),
      steps: [],
      mode: "strum",
      pattern: run.pattern,
      beats: run.beats,
      bpm: run.bpm,
      bars: run.bars,
      toleranceSeconds: STRUM_TOLERANCE,
      latencySeconds: round(latencySeconds(), 3),
      beginsAtSeconds: round(begins - start, 3),
      endsAtSeconds: round(ends - start, 3),
      // Every stroke the pattern asked for, with when it was due.
      strokes: judge.results.map((result) => ({
        place: result.place,
        dueAtSeconds: round(result.time - start, 3),
        hit: result.hit,
        errorMs: result.error === null ? null : Math.round(result.error * 1000),
      })),
      // Every strum that was heard, and those of them that no stroke took.
      heardAtSeconds: heard.map((time) => round(time - start, 3)),
      extrasAtSeconds: judge.extras.map((time) => round(time - start, 3)),
    };
  }
  if (lastChanges !== null) {
    const { config, counter, begins, ends } = lastChanges;
    return {
      ...common,
      mode: "changes",
      chords: config.chords.map((name) => {
        const chord = findChord(name);
        return { name, pitches: chord === undefined ? [] : chordPitches(chord) };
      }),
      strict: counter.strict,
      beginsAtSeconds: round(begins - start, 3),
      endsAtSeconds: round(ends - start, 3),
      count: counter.count,
      // Every strum that was told to be one of the two chords, 0 or 1.
      events: counter.events.map((event) => ({
        strumAtSeconds: round(event.strum - start, 3),
        judgedAtSeconds: round(event.time - start, 3),
        chord: event.chord,
        counted: event.counted,
      })),
    };
  }
  if (mode.value === "tempo") {
    const all = pass !== null && !finishedPasses.includes(pass) ? [...finishedPasses, pass] : finishedPasses;
    return {
      ...common,
      mode: "tempo",
      bars: config === null ? null : { from: config.from + 1, to: config.to + 1 },
      scoreTempo: scoreTempo(),
      // The tracks that played along, by their place in the score.
      playedAlong: config === null ? [] : heardTracks(config).map((index) => index + 1),
      playedAlongVolume: settings.value.backingVolume,
      // The recording that played along: its stems, its tempo, and where in
      // it the first bar begins.
      recording:
        config?.recording && recording.value !== null
          ? {
              stems: recording.value.stems.filter((stem) => stem.on).map((stem) => stem.name),
              // The tempo it runs at by itself; a pass may have slowed it down.
              bpm: recording.value.placement?.bpm ?? null,
              firstBarAtSeconds: recording.value.placement?.offset ?? null,
            }
          : null,
      passes: all.map((one) => ({
        speedPercent: one.speed,
        // Which of the notes were asked for: those on the beats, on the half beats, or all.
        detail: one.detail,
        bpm: round(one.plan.bpm, 2),
        latencySeconds: round(one.latency, 3),
        toleranceSeconds: one.tolerance,
        finished: one.session.done,
        // When each attack was expected to be detected; compare with
        // `onsetsSeconds`.
        expectedSeconds: one.expected.map((time) => round(time - start, 3)),
        results: one.session.results.map((r) =>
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
    results: (waitSession?.results ?? []).map((r) => ({
      index: r.index,
      label: rangeSteps.value[r.index].label,
      pitches: rangeSteps.value[r.index].pitches,
      acceptedAtSeconds: round(r.acceptedAt - start, 3),
      waitedSeconds: round(r.waited, 3),
      latencySeconds: r.latency === null ? null : round(r.latency, 3),
      onsets: r.onsets,
      via: r.via,
      levelDb: round(r.levelDb, 1),
    })),
  };
}


/**
 * Downloads the session's audio and its description under one name, made of
 * the piece and the time the session started. For reporting misjudgements.
 */
export function exportSample(note: string): void {
  if (take === null) {
    return;
  }
  const subject =
    lastStrum !== null
      ? `strum-${lastStrum.config.pattern.replaceAll("-", "_")}-${lastStrum.config.bpm}`
      : lastChanges !== null
        ? `changes-${lastChanges.config.chords.join("-")}`
        : piece.value?.kind === "file"
          ? piece.value.name
          : (piece.value?.id ?? "score");
  const source = subject.replace(/[^\p{L}\p{N}_-]+/gu, "-");
  const t = take.startedAt;
  const pad = (value: number) => String(value).padStart(2, "0");
  const name =
    `${source || "score"}_${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}` +
    `-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
  const report = { ...buildReport(take, note.trim()), audioFile: `${name}.wav` };
  download(encodeWav(take.blocks, take.sampleRate), `${name}.wav`);
  download(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }), `${name}.json`);
}
