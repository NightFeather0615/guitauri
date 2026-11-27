import { Fft } from "./fft";

/** Tunable parameters of {@link OnsetDetector}. */
export interface OnsetOptions {
  fftSize: number;
  /** Relative spectral rise that counts as an attack. */
  threshold: number;
  /** Minimum time in seconds between two onsets. */
  refractory: number;
  /** Spectrum sum below which nothing counts as an attack. */
  silence: number;
}

export const DEFAULT_ONSET_OPTIONS: OnsetOptions = {
  fftSize: 1024,
  threshold: 0.5,
  refractory: 0.06,
  silence: 0.01,
};

/** Earlier spectra each bin is compared against. */
const HISTORY = 3;

/**
 * Detects note attacks from the relative rise of the magnitude spectrum.
 *
 * A plucked string shows up as new energy across many bins at once, also
 * when earlier notes are still ringing. Each bin is compared against its
 * maximum over the last few hops, so partials of ringing notes that beat
 * against each other do not look like attacks. Legato notes (hammer-ons,
 * slides) usually do not trigger it.
 */
export class OnsetDetector {
  /** Relative spectral rise of the most recent frame, for display. */
  lastFlux = 0;

  private readonly options: OnsetOptions;
  private readonly fft: Fft;
  private readonly spectra: Float32Array[];
  private newest = 0;
  private readonly firstBin: number;
  private readonly lastBin: number;
  private readonly hopSeconds: number;
  private sinceOnset = Infinity;
  private frames = 0;
  private wasAbove = false;

  constructor(
    sampleRate: number,
    hopSize: number,
    options: Partial<OnsetOptions> = {},
  ) {
    this.options = { ...DEFAULT_ONSET_OPTIONS, ...options };
    const size = this.options.fftSize;
    this.fft = new Fft(size);
    this.spectra = Array.from(
      { length: HISTORY + 1 },
      () => new Float32Array(size / 2 + 1),
    );
    const binHz = sampleRate / size;
    this.firstBin = Math.max(1, Math.round(80 / binHz));
    this.lastBin = Math.min(size / 2, Math.round(5000 / binHz));
    this.hopSeconds = hopSize / sampleRate;
  }

  /** Feeds the latest samples; returns true on the hop where a note starts. */
  process(input: Float32Array): boolean {
    this.newest = (this.newest + 1) % this.spectra.length;
    const current = this.spectra[this.newest];
    this.fft.magnitudes(input, current);

    let rise = 0;
    let before = 0;
    let now = 0;
    for (let k = this.firstBin; k <= this.lastBin; k++) {
      let ceiling = 0;
      for (const spectrum of this.spectra) {
        if (spectrum !== current && spectrum[k] > ceiling) {
          ceiling = spectrum[k];
        }
      }
      if (current[k] > ceiling) {
        rise += current[k] - ceiling;
      }
      before += ceiling;
      now += current[k];
    }
    const o = this.options;
    this.lastFlux = rise / (before + o.silence);
    this.sinceOnset += this.hopSeconds;

    // The first frames only show the stream starting, not a note.
    this.frames++;
    const warm = this.frames > this.spectra.length;
    const above = warm && this.lastFlux > o.threshold && now > o.silence;
    const onset = above && !this.wasAbove && this.sinceOnset >= o.refractory;
    this.wasAbove = above;
    if (onset) {
      this.sinceOnset = 0;
    }
    return onset;
  }
}
