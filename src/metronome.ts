/**
 * Clicks for the metronome and for measuring latency.
 *
 * The metronome has several sounds to choose from. All but one lie where a
 * guitar does, which is easy on the ear, and which the attack detector
 * hears: played through speakers, they reach the microphone and are taken
 * for playing. They are for headphones. The sound called "high" sits above
 * 5 kHz, where the detector does not listen, and is for speakers.
 */
import { STEMDECK_CLICK_SOUNDS } from "./click-sounds";

export type ClickKind = "accent" | "group" | "beat" | "cue";

/** What a beat of the metronome may be: the first of a bar, of a group within it, or any other. */
export type BeatKind = Exclude<ClickKind, "cue">;

/** One of the things that sound together in a click. */
export type ClickPart =
  | {
      type: "sine";
      /** Frequency in Hz, and what it glides to within `sweep` seconds, if it does. */
      freq: number;
      freqEnd?: number;
      sweep?: number;
      /** Seconds after it begins at which it is loudest, and at which it is over. */
      attack: number;
      decay: number;
      /** How loud it gets, 0 to 1. */
      peak: number;
    }
  | {
      /** Noise through a band-pass filter around `center` Hz, as sharp as `q`. */
      type: "noise";
      center: number;
      q: number;
      /** What the noise is drawn from, so that it is the same every time. */
      seed: number;
      attack: number;
      decay: number;
      peak: number;
    };

/** A sound of the metronome. */
export interface ClickSound {
  id: string;
  /**
   * How its parts rise and fall: struck, as a thing that is hit and dies
   * away, or as a bell curve, which keeps a tone narrow in frequency.
   */
  shape: "struck" | "bell";
  /** How loud it is against the other sounds, so that they seem alike. */
  gain: number;
  /**
   * Whether the attack detector is deaf to it, so that it may come from
   * speakers while a microphone listens.
   */
  unheard: boolean;
  voices: Record<BeatKind, readonly ClickPart[]>;
}

/** How loud the loudest click is, of full scale. */
const CLICK_LEVEL = 0.7;

/** A tone that swells and fades within `seconds`. */
const tone = (freq: number, seconds: number, peak: number): ClickPart => ({
  type: "sine",
  freq,
  attack: seconds / 2,
  decay: seconds,
  peak,
});

/**
 * The sounds the metronome can have. The first is the one it has unless
 * another is chosen. All but the last are StemDeck's; see `click-sounds.ts`
 * for where they come from and the licence they are under.
 */
export const CLICK_SOUNDS: readonly ClickSound[] = [
  ...STEMDECK_CLICK_SOUNDS.presets
    .map((sound) => ({ ...sound, shape: "struck" as const, unheard: false }))
    .sort((a, b) => Number(b.id === STEMDECK_CLICK_SOUNDS.default) - Number(a.id === STEMDECK_CLICK_SOUNDS.default)),
  {
    // What the metronome sounded like before there was a choice.
    id: "high",
    shape: "bell",
    gain: 1,
    unheard: true,
    voices: {
      accent: [tone(7000, 0.03, 1)],
      group: [tone(6400, 0.03, 0.8)],
      beat: [tone(5800, 0.03, 0.64)],
    },
  },
];

/** For measuring latency: this one has to be heard by the detector. */
const CUE: readonly ClickPart[] = [tone(1500, 0.03, 1)];

/** The sound with an id, or the first one if there is none with it. */
export function clickSound(id: string): ClickSound {
  return CLICK_SOUNDS.find((sound) => sound.id === id) ?? CLICK_SOUNDS[0];
}

/**
 * Which click a beat gets: counted from zero within a bar of `beatsPerBar`.
 * A bar of six, nine or twelve beats falls into groups of three, as in 6/8.
 */
export function beatKind(beat: number, beatsPerBar: number): BeatKind {
  const inBar = ((beat % beatsPerBar) + beatsPerBar) % beatsPerBar;
  if (inBar === 0) {
    return "accent";
  }
  return beatsPerBar > 3 && beatsPerBar % 3 === 0 && inBar % 3 === 0 ? "group" : "beat";
}

/** Numbers between -1 and 1 that are the same for the same seed. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return (((mixed ^ (mixed >>> 14)) >>> 0) / 2147483648) - 1;
  };
}

/** Adds one part of a click to `out`. */
function addPart(out: Float32Array, part: ClickPart, shape: ClickSound["shape"], sampleRate: number): void {
  const length = Math.min(out.length, Math.round(part.decay * sampleRate));
  const floor = STEMDECK_CLICK_SOUNDS.floor;
  const random = part.type === "noise" ? seeded(part.seed) : null;
  // A band-pass filter for the noise, with its loudest at the centre.
  let b0 = 0;
  let a1 = 0;
  let a2 = 0;
  if (part.type === "noise") {
    const turn = (2 * Math.PI * part.center) / sampleRate;
    const alpha = Math.sin(turn) / (2 * part.q);
    b0 = alpha / (1 + alpha);
    a1 = (-2 * Math.cos(turn)) / (1 + alpha);
    a2 = (1 - alpha) / (1 + alpha);
  }
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  let phase = 0;
  for (let i = 0; i < length; i++) {
    const time = i / sampleRate;
    let level: number;
    if (shape === "bell") {
      level = part.peak * Math.sin((Math.PI * i) / length) ** 2;
    } else if (time <= part.attack) {
      level = floor * (part.peak / floor) ** (time / part.attack);
    } else {
      level = part.peak * (floor / part.peak) ** ((time - part.attack) / (part.decay - part.attack));
    }
    let sample: number;
    if (part.type === "sine") {
      const glided =
        part.freqEnd === undefined || part.sweep === undefined
          ? part.freq
          : part.freq * (part.freqEnd / part.freq) ** Math.min(1, time / part.sweep);
      sample = Math.sin(phase);
      phase += (2 * Math.PI * glided) / sampleRate;
    } else {
      const x0 = (random as () => number)();
      sample = b0 * (x0 - x2) - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x0;
      y2 = y1;
      y1 = sample;
    }
    out[i] += level * sample;
  }
}

/**
 * The samples of a click, as loud as it is played. `sound` is the id of the
 * sound the metronome has; the click for measuring latency is always the
 * same.
 */
export function renderClick(kind: ClickKind, sound: string, sampleRate: number): Float32Array {
  const chosen = clickSound(sound);
  const parts = kind === "cue" ? CUE : chosen.voices[kind];
  const shape = kind === "cue" ? "bell" : chosen.shape;
  const gain = kind === "cue" ? 1 : chosen.gain;
  const seconds = Math.max(...parts.map((part) => part.decay));
  const out = new Float32Array(Math.round(seconds * sampleRate));
  for (const part of parts) {
    addPart(out, part, shape, sampleRate);
  }
  for (let i = 0; i < out.length; i++) {
    out[i] *= CLICK_LEVEL * gain;
  }
  return out;
}

/** The clicks that were played already, as audio, by sound, kind and sample rate. */
const rendered = new Map<string, AudioBuffer>();

/** Schedules one click at `time` on the clock of `output`'s context. */
export function playClick(output: AudioNode, time: number, kind: ClickKind, sound = CLICK_SOUNDS[0].id): void {
  const context = output.context;
  const key = `${kind === "cue" ? "" : clickSound(sound).id}|${kind}|${context.sampleRate}`;
  let buffer = rendered.get(key);
  if (buffer === undefined) {
    const samples = renderClick(kind, sound, context.sampleRate);
    buffer = new AudioBuffer({ numberOfChannels: 1, length: samples.length, sampleRate: context.sampleRate });
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    rendered.set(key, buffer);
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(output);
  source.start(time);
}

/** How far ahead clicks are scheduled, and how often, in seconds. */
const AHEAD = 0.2;
const INTERVAL = 0.05;

/** A steady metronome that runs until it is stopped. */
export class Metronome {
  /** Time on the context's clock of the first beat, or null when stopped. */
  startTime: number | null = null;
  /** Seconds per beat while running. */
  beatSeconds = 0;

  private timer: number | null = null;
  private scheduled = 0;
  private beatsPerBar = 4;

  /** `sound` tells which sound the clicks have, each time one is due. */
  constructor(
    private readonly context: AudioContext,
    private readonly sound: () => string = () => CLICK_SOUNDS[0].id,
  ) {}

  get running(): boolean {
    return this.timer !== null;
  }

  start(bpm: number, beatsPerBar: number): void {
    this.stop();
    this.beatSeconds = 60 / bpm;
    this.beatsPerBar = beatsPerBar;
    this.startTime = this.context.currentTime + 0.1;
    this.scheduled = 0;
    this.pump();
    this.timer = window.setInterval(() => this.pump(), INTERVAL * 1000);
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
    }
    this.timer = null;
    this.startTime = null;
  }

  /** The beat sounding now, counted from zero, or -1 before the first. */
  beatNow(): number {
    if (this.startTime === null) {
      return -1;
    }
    return Math.floor((this.context.currentTime - this.startTime) / this.beatSeconds);
  }

  /** Seconds since the beat sounding now began. */
  sinceBeat(): number {
    if (this.startTime === null) {
      return Infinity;
    }
    const elapsed = this.context.currentTime - this.startTime;
    return elapsed < 0 ? Infinity : elapsed % this.beatSeconds;
  }

  private pump(): void {
    if (this.startTime === null) {
      return;
    }
    const until = this.context.currentTime + AHEAD;
    for (;;) {
      const time = this.startTime + this.scheduled * this.beatSeconds;
      if (time > until) {
        break;
      }
      // After a pause of the page, skip the clicks that are already past.
      if (time >= this.context.currentTime) {
        playClick(this.context.destination, time, beatKind(this.scheduled, this.beatsPerBar), this.sound());
      }
      this.scheduled++;
    }
  }
}

/** The median of `values`; they must not be empty. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The outcome of measuring latency with a row of clicks. */
export interface LatencyMeasurement {
  /** Median time from a click being scheduled to an attack being heard. */
  latency: number;
  /** Clicks that were answered by an attack. */
  heard: number;
  /** Median distance of the single measurements from `latency`. */
  spread: number;
}

/** How long after a click an attack still answers it, in seconds. */
const ANSWER_WINDOW = 0.45;

/**
 * Works out the latency from the times clicks were scheduled at and the
 * times attacks were heard, both on one clock. Returns null when fewer than
 * `needed` clicks were answered.
 *
 * An attack a little before its click still answers it: someone playing
 * along tends to be early.
 */
export function measureLatency(
  clicks: readonly number[],
  attacks: readonly number[],
  needed = 5,
): LatencyMeasurement | null {
  const delays: number[] = [];
  for (const click of clicks) {
    const answer = attacks.find(
      (attack) => attack >= click - 0.05 && attack < click + ANSWER_WINDOW,
    );
    if (answer !== undefined) {
      delays.push(answer - click);
    }
  }
  if (delays.length < needed) {
    return null;
  }
  const latency = median(delays);
  return {
    latency,
    heard: delays.length,
    spread: median(delays.map((delay) => Math.abs(delay - latency))),
  };
}
