/**
 * Clicks for the metronome and for measuring latency.
 *
 * The metronome's clicks sit above 5 kHz, where the attack detector does not
 * listen, and far above the notes that are judged. Played through speakers,
 * they reach the microphone without being taken for the player's attack.
 */
export type ClickKind = "accent" | "beat" | "cue";

/** Frequency in Hz and gain of each kind of click. */
export const CLICKS: Record<ClickKind, { frequency: number; gain: number }> = {
  accent: { frequency: 7000, gain: 0.7 },
  beat: { frequency: 5800, gain: 0.45 },
  // For measuring latency: this one has to be heard by the detector.
  cue: { frequency: 1500, gain: 0.7 },
};

/** Length of a click in seconds. */
export const CLICK_SECONDS = 0.03;

/** A bell-shaped envelope, which keeps the click narrow in frequency. */
const ENVELOPE = Float32Array.from({ length: 33 }, (_, i) => Math.sin((Math.PI * i) / 32) ** 2);

/** Schedules one click at `time` on the clock of `output`'s context. */
export function playClick(output: AudioNode, time: number, kind: ClickKind): void {
  const context = output.context;
  const { frequency, gain } = CLICKS[kind];
  const oscillator = context.createOscillator();
  oscillator.frequency.value = frequency;
  const envelope = context.createGain();
  envelope.gain.value = 0;
  envelope.gain.setValueCurveAtTime(
    ENVELOPE.map((value) => value * gain),
    time,
    CLICK_SECONDS,
  );
  oscillator.connect(envelope).connect(output);
  oscillator.start(time);
  oscillator.stop(time + CLICK_SECONDS + 0.01);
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

  constructor(private readonly context: AudioContext) {}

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
        playClick(
          this.context.destination,
          time,
          this.scheduled % this.beatsPerBar === 0 ? "accent" : "beat",
        );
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
