import { Fft } from "./fft";

/** Tunable parameters of {@link ChromaAnalyzer}. */
export interface ChromaOptions {
  fftSize: number;
  /** Lowest frequency in Hz that contributes. */
  minFrequency: number;
  /** Highest frequency in Hz that contributes. */
  maxFrequency: number;
  /** Peaks above this frequency are attenuated by `rolloff / f`. */
  rolloffFrequency: number;
  /** Peaks weaker than this fraction of the strongest peak are ignored. */
  relativeFloor: number;
  /** Peaks weaker than this absolute amplitude are ignored. */
  absoluteFloor: number;
  /** Exponent applied to peak amplitudes; below 1 lifts weak chord tones. */
  compression: number;
}

export const DEFAULT_CHROMA_OPTIONS: ChromaOptions = {
  fftSize: 8192,
  minFrequency: 70,
  maxFrequency: 1600,
  rolloffFrequency: 500,
  relativeFloor: 0.05,
  absoluteFloor: 1e-4,
  compression: 0.67,
};

/**
 * Spectral peaks of one analysis window, as parallel arrays.
 *
 * The arrays are reused between windows; copy them to keep them.
 */
export interface SpectralPeaks {
  frequencies: number[];
  amplitudes: number[];
  /** The whole magnitude spectrum the peaks were picked from. */
  magnitudes: Float32Array;
  /** Spacing of the analysis bins in Hz. */
  binHz: number;
  /** Highest frequency at which peaks are picked. */
  maxFrequency: number;
}

function pitchClass(midi: number): number {
  return ((Math.round(midi) % 12) + 12) % 12;
}

function midiOf(frequency: number): number {
  return 69 + 12 * Math.log2(frequency / 440);
}

function peakWeight(
  frequency: number,
  amplitude: number,
  options: ChromaOptions,
): number {
  const rolloff =
    frequency > options.rolloffFrequency
      ? options.rolloffFrequency / frequency
      : 1;
  return amplitude ** options.compression * rolloff;
}

/**
 * Computes a 12-bin pitch class profile (index 0 is C) from spectral peaks.
 *
 * Only peaks count, each at its interpolated frequency. A plain bin-to-pitch
 * mapping would smear low notes over their neighbours, because the main lobe
 * of the window is wider than a semitone below about 200 Hz.
 */
export class ChromaAnalyzer {
  readonly fftSize: number;
  /** Peaks found by the latest call to {@link process}. */
  readonly peaks: SpectralPeaks;

  private readonly options: ChromaOptions;
  private readonly fft: Fft;
  private readonly magnitudes: Float32Array;
  private readonly binHz: number;
  private readonly firstBin: number;
  private readonly lastBin: number;

  constructor(sampleRate: number, options: Partial<ChromaOptions> = {}) {
    this.options = { ...DEFAULT_CHROMA_OPTIONS, ...options };
    this.fftSize = this.options.fftSize;
    this.fft = new Fft(this.fftSize);
    this.magnitudes = new Float32Array(this.fftSize / 2 + 1);
    this.binHz = sampleRate / this.fftSize;
    this.peaks = {
      frequencies: [],
      amplitudes: [],
      magnitudes: this.magnitudes,
      binHz: this.binHz,
      maxFrequency: this.options.maxFrequency,
    };
    this.firstBin = Math.max(
      1,
      Math.floor(this.options.minFrequency / this.binHz),
    );
    this.lastBin = Math.min(
      this.fftSize / 2 - 1,
      Math.ceil(this.options.maxFrequency / this.binHz),
    );
  }

  /**
   * Writes the profile of the last `fftSize` samples of `input` into `out`,
   * normalized to sum to 1, and updates {@link peaks}.
   *
   * Returns the total weight before normalization; 0 means no usable peak,
   * and `out` is then all zeros.
   */
  process(input: Float32Array, out: Float32Array): number {
    const m = this.magnitudes;
    const o = this.options;
    this.fft.magnitudes(input, m);

    let strongest = 0;
    for (let k = this.firstBin; k <= this.lastBin; k++) {
      if (m[k] > strongest) {
        strongest = m[k];
      }
    }
    out.fill(0);
    this.peaks.frequencies.length = 0;
    this.peaks.amplitudes.length = 0;
    const floor = Math.max(o.absoluteFloor, strongest * o.relativeFloor);
    let total = 0;
    for (let k = this.firstBin; k <= this.lastBin; k++) {
      const peak = m[k];
      if (peak < floor || peak <= m[k - 1] || peak < m[k + 1]) {
        continue;
      }
      // Parabolic interpolation on log magnitudes.
      const a = Math.log(m[k - 1] + 1e-12);
      const b = Math.log(peak + 1e-12);
      const c = Math.log(m[k + 1] + 1e-12);
      const denominator = a - 2 * b + c;
      const shift = denominator < -1e-12 ? (0.5 * (a - c)) / denominator : 0;
      const frequency = (k + shift) * this.binHz;
      if (frequency < o.minFrequency || frequency > o.maxFrequency) {
        continue;
      }
      this.peaks.frequencies.push(frequency);
      this.peaks.amplitudes.push(peak);

      const midi = midiOf(frequency);
      const inTune = Math.cos(Math.PI * (midi - Math.round(midi))) ** 2;
      const weight = peakWeight(frequency, peak, o) * inTune;
      out[pitchClass(midi)] += weight;
      total += weight;
    }
    if (total > 0) {
      for (let i = 0; i < 12; i++) {
        out[i] /= total;
      }
    }
    return total;
  }
}

/**
 * Share of the energy at the harmonics of `fundamental` that sits on the
 * odd ones (1st, 3rd, 5th), from 0 to 1.
 *
 * A pitch detector can report the octave below the note that is sounding.
 * The note it then names has no odd harmonics, which this exposes.
 */
export function oddHarmonicShare(
  peaks: SpectralPeaks,
  fundamental: number,
): number {
  let odd = 0;
  let even = 0;
  for (let i = 0; i < peaks.frequencies.length; i++) {
    const ratio = peaks.frequencies[i] / fundamental;
    const harmonic = Math.round(ratio);
    if (harmonic < 1 || harmonic > 6) {
      continue;
    }
    if (Math.abs(1200 * Math.log2(ratio / harmonic)) > 40) {
      continue;
    }
    if (harmonic % 2 === 1) {
      odd += peaks.amplitudes[i];
    } else {
      even += peaks.amplitudes[i];
    }
  }
  return odd + even > 0 ? odd / (odd + even) : 0;
}
