/**
 * Tracks of a score as audio, to play along with: the other parts as a
 * backing, or the part that is practised as a guide.
 *
 * The audio is made ahead of time and not played by alphaTab's player, so
 * that it can be started on the clock the clicks and the judging run on.
 * Like a pass in tempo mode, it holds one tempo throughout and plays every
 * bar once: tempo changes and repeats in the score are left out. Otherwise
 * the bars would not fall where the pass expects them.
 */
import * as alphaTab from "@coderline/alphatab";
import { TICKS_PER_QUARTER } from "./score";

/** What to render. */
export interface BackingRequest {
  score: alphaTab.model.Score;
  /** Indices of the tracks that are to be heard. */
  tracks: readonly number[];
  /** The bars to render, counted from zero and both inclusive. */
  from: number;
  to: number;
  /** Quarter notes per minute. */
  bpm: number;
  sampleRate: number;
  /** A SoundFont 2 file to take the instruments from. */
  soundFont: Uint8Array;
}

/** Seconds at the end over which the audio fades, so as not to end in a click. */
const FADE = 0.02;

const NEVER: alphaTab.IEventEmitter & alphaTab.IEventEmitterOfT<number> = {
  on: () => () => {},
  off: () => {},
};

/**
 * An output that plays nothing. The synthesizer wants one to exist, though
 * audio that is exported never passes through it.
 */
class NoOutput implements alphaTab.synth.ISynthOutput {
  readonly ready = NEVER;
  readonly samplesPlayed = NEVER;
  readonly sampleRequest = NEVER;

  constructor(readonly sampleRate: number) {}

  open(): void {}
  play(): void {}
  destroy(): void {}
  pause(): void {}
  addSamples(): void {}
  resetSamples(): void {}
  activate(): void {}

  async enumerateOutputDevices(): Promise<alphaTab.synth.ISynthOutputDevice[]> {
    return [];
  }

  async setOutputDevice(): Promise<void> {}

  async getOutputDevice(): Promise<alphaTab.synth.ISynthOutputDevice | null> {
    return null;
  }
}

/**
 * A copy of `score` that plays straight through at `bpm`: without repeats,
 * jumps or changes of tempo.
 */
function straightened(score: alphaTab.model.Score, bpm: number): alphaTab.model.Score {
  const { JsonConverter } = alphaTab.model;
  const copy = JsonConverter.jsObjectToScore(
    JsonConverter.scoreToJsObject(score),
    new alphaTab.Settings(),
  );
  for (const bar of copy.masterBars) {
    bar.isRepeatStart = false;
    bar.repeatCount = 0;
    bar.alternateEndings = 0;
    bar.directions = null;
    bar.tempoAutomations = [];
    bar.syncPoints = undefined;
  }
  // A score takes its tempo from the first bar.
  const tempo = new alphaTab.model.Automation();
  tempo.type = alphaTab.model.AutomationType.Tempo;
  tempo.value = bpm;
  copy.masterBars[0]?.tempoAutomations.push(tempo);
  return copy;
}

/** The MIDI channels an event may be on. */
function channelOf(event: alphaTab.midi.MidiEvent): number | null {
  const channel = (event as { channel?: unknown }).channel;
  return typeof channel === "number" ? channel : null;
}

/**
 * Renders a backing bit by bit, so that whoever asks for it can let other
 * things happen in between.
 */
export class BackingRender {
  /** How long the audio is, in sample frames. */
  readonly frames: number;

  private readonly exporter: alphaTab.synth.IAlphaSynthAudioExporter | null;
  private readonly sampleRate: number;
  private written = 0;
  private finished = false;

  constructor(request: BackingRequest) {
    const { score, bpm, sampleRate } = request;
    this.sampleRate = sampleRate;
    const first = score.masterBars[request.from];
    const last = score.masterBars[request.to];
    const heard = request.tracks.filter((index) => score.tracks[index] !== undefined);
    if (first === undefined || last === undefined || last.index < first.index || heard.length === 0) {
      this.frames = 0;
      this.exporter = null;
      this.finished = true;
      return;
    }
    const ticks = last.start + last.calculateDuration() - first.start;
    this.frames = Math.round((ticks * 60 * sampleRate) / (bpm * TICKS_PER_QUARTER));

    const copy = straightened(score, bpm);
    const midi = new alphaTab.midi.MidiFile();
    const generator = new alphaTab.midi.MidiFileGenerator(
      copy,
      new alphaTab.Settings(),
      new alphaTab.midi.AlphaSynthMidiFileHandler(midi),
    );
    generator.applyTranspositionPitches = false;
    generator.generate();

    // Tracks that are not to be heard lose their events. Turning them down
    // instead would have the synthesizer play them all the same.
    const wanted = new Set<number>();
    const unwanted = new Set<number>();
    copy.tracks.forEach((track, index) => {
      const channels = heard.includes(index) ? wanted : unwanted;
      channels.add(track.playbackInfo.primaryChannel);
      channels.add(track.playbackInfo.secondaryChannel);
    });
    for (const track of midi.tracks) {
      const kept = track.events.filter((event) => {
        const channel = channelOf(event);
        return channel === null || wanted.has(channel) || !unwanted.has(channel);
      });
      track.events.length = 0;
      track.events.push(...kept);
    }

    const options = new alphaTab.synth.AudioExportOptions();
    options.sampleRate = sampleRate;
    options.masterVolume = 1;
    options.metronomeVolume = 0;
    options.useSyncPoints = false;
    options.soundFonts = [request.soundFont];
    const range = new alphaTab.synth.PlaybackRange();
    // A grace note before the first beat shifts everything in the MIDI file.
    range.startTick = first.start + midi.tickShift;
    range.endTick = range.startTick + ticks;
    options.playbackRange = range;
    const synth = new alphaTab.synth.AlphaSynth(new NoOutput(sampleRate), 0);
    this.exporter = synth.exportAudio(options, midi, [], generator.transpositionPitches);
  }

  get done(): boolean {
    return this.finished;
  }

  /** The share of the audio that is rendered, 0 to 1. */
  get progress(): number {
    return this.frames === 0 ? 1 : Math.min(1, this.written / this.frames);
  }

  /**
   * Renders about `seconds` more into `left` and `right`, which hold the
   * whole of the audio. Returns whether it is all there.
   */
  step(left: Float32Array, right: Float32Array, seconds: number): boolean {
    if (this.finished || this.exporter === null) {
      return true;
    }
    const chunk = this.exporter.render(seconds * 1000);
    const samples = chunk?.samples ?? new Float32Array(0);
    const count = Math.min(samples.length >> 1, this.frames - this.written);
    for (let i = 0; i < count; i++) {
      left[this.written + i] = samples[2 * i];
      right[this.written + i] = samples[2 * i + 1];
    }
    this.written += count;
    if (chunk === undefined || this.written >= this.frames) {
      this.finished = true;
      const fade = Math.min(this.written, Math.round(FADE * this.sampleRate));
      for (let i = 0; i < fade; i++) {
        const at = this.written - 1 - i;
        left[at] *= i / fade;
        right[at] *= i / fade;
      }
    }
    return this.finished;
  }
}

/** Renders the whole of a backing at once. */
export function renderBacking(request: BackingRequest): { left: Float32Array; right: Float32Array } {
  const render = new BackingRender(request);
  const left = new Float32Array(render.frames);
  const right = new Float32Array(render.frames);
  while (!render.step(left, right, 1)) {
    // Until it is all there.
  }
  return { left, right };
}
