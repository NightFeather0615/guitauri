/** A monophonic pitch estimate. */
export interface PitchEstimate {
  /** Fundamental frequency in Hz. */
  frequency: number;
  /** Fractional MIDI note number of `frequency`. */
  midi: number;
  /** Periodicity from 0 (noise) to 1 (perfectly periodic). */
  clarity: number;
}

/** Converts a frequency in Hz to a fractional MIDI note number. */
export function frequencyToMidi(frequency: number): number {
  return 69 + 12 * Math.log2(frequency / 440);
}

/**
 * A radix-2 FFT in double precision, for the correlation below: there, small
 * differences of large sums are what matters.
 */
class Transform {
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly reversed: Uint32Array;

  constructor(readonly size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) {
      throw new Error(`FFT size must be a power of two, got ${size}`);
    }
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = Math.sin((2 * Math.PI * i) / size);
    }
    const bits = Math.log2(size);
    this.reversed = new Uint32Array(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) {
        r |= ((i >> b) & 1) << (bits - 1 - b);
      }
      this.reversed[i] = r;
    }
  }

  /** Transforms the complex signal in `re` and `im` in place. */
  forward(re: Float64Array, im: Float64Array): void {
    const n = this.size;
    for (let i = 0; i < n; i++) {
      const j = this.reversed[i];
      if (j > i) {
        const tr = re[i];
        re[i] = re[j];
        re[j] = tr;
        const ti = im[i];
        im[i] = im[j];
        im[j] = ti;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const step = n / len;
      for (let start = 0; start < n; start += len) {
        for (let k = 0; k < half; k++) {
          const wr = this.cos[k * step];
          const wi = -this.sin[k * step];
          const a = start + k;
          const b = a + half;
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
      }
    }
  }
}

/**
 * YIN pitch detector (de Cheveigné and Kawahara, 2002).
 *
 * It works on periodicity, so it still finds a low note whose fundamental a
 * small microphone has filtered out.
 */
export class YinDetector {
  readonly bufferSize: number;
  private readonly sampleRate: number;
  private readonly tauMin: number;
  private readonly tauMax: number;
  private readonly integration: number;
  private readonly threshold: number;
  private readonly cmnd: Float32Array;
  private readonly transform: Transform;
  /** The beginning of the buffer, as long as the sums run, and the whole. */
  private readonly headRe: Float64Array;
  private readonly headIm: Float64Array;
  private readonly wholeRe: Float64Array;
  private readonly wholeIm: Float64Array;
  /** For each index, the energy of the samples before it. */
  private readonly energy: Float64Array;

  constructor(
    sampleRate: number,
    {
      bufferSize = 2048,
      minFrequency = 70,
      maxFrequency = 1500,
      threshold = 0.15,
    } = {},
  ) {
    this.sampleRate = sampleRate;
    this.bufferSize = bufferSize;
    this.tauMin = Math.max(2, Math.floor(sampleRate / maxFrequency));
    this.tauMax = Math.min(
      Math.ceil(sampleRate / minFrequency),
      Math.floor(bufferSize / 2),
    );
    this.integration = bufferSize - this.tauMax - 1;
    this.threshold = threshold;
    this.cmnd = new Float32Array(this.tauMax + 2);
    this.transform = new Transform(bufferSize);
    this.headRe = new Float64Array(bufferSize);
    this.headIm = new Float64Array(bufferSize);
    this.wholeRe = new Float64Array(bufferSize);
    this.wholeIm = new Float64Array(bufferSize);
    this.energy = new Float64Array(bufferSize + 1);
  }

  /** Estimates the pitch of the last `bufferSize` samples of `input`. */
  detect(input: Float32Array): PitchEstimate | null {
    const offset = input.length - this.bufferSize;
    if (offset < 0) {
      throw new Error("Input is shorter than the YIN buffer");
    }
    const { cmnd, tauMax, tauMin, integration } = this;
    const last = tauMax + 1;

    // The difference function: for each lag, the sum over the first
    // `integration` samples of the squared difference between a sample and
    // the one a lag later. Multiplied out, that is the energy of the first
    // samples, plus the energy of those a lag later, minus twice their
    // correlation. The correlations of all lags come from three transforms
    // instead of one sum per lag, which is what made this the costliest
    // part of the analysis by far.
    const n = this.bufferSize;
    const { headRe, headIm, wholeRe, wholeIm, energy } = this;
    for (let i = 0; i < n; i++) {
      const sample = input[offset + i];
      headRe[i] = i < integration ? sample : 0;
      headIm[i] = 0;
      wholeRe[i] = sample;
      wholeIm[i] = 0;
      energy[i + 1] = energy[i] + sample * sample;
    }
    this.transform.forward(headRe, headIm);
    this.transform.forward(wholeRe, wholeIm);
    // The conjugate of the one spectrum times the other, conjugated once
    // more so that a forward transform takes it back. No lag wraps around:
    // the last sample that the longest lag reaches is the last of the buffer.
    for (let k = 0; k < n; k++) {
      const re = headRe[k] * wholeRe[k] + headIm[k] * wholeIm[k];
      const im = headRe[k] * wholeIm[k] - headIm[k] * wholeRe[k];
      headRe[k] = re;
      headIm[k] = -im;
    }
    this.transform.forward(headRe, headIm);

    // Cumulative mean normalized difference function.
    cmnd[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= last; tau++) {
      const correlation = headRe[tau] / n;
      const sum = Math.max(0, energy[integration] + energy[tau + integration] - energy[tau] - 2 * correlation);
      running += sum;
      cmnd[tau] = running > 0 ? (sum * tau) / running : 1;
    }
    if (running <= 1e-12) {
      return null;
    }

    let best = -1;
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (cmnd[tau] < this.threshold) {
        while (tau + 1 <= tauMax && cmnd[tau + 1] < cmnd[tau]) {
          tau++;
        }
        best = tau;
        break;
      }
    }
    if (best < 0) {
      best = tauMin;
      for (let tau = tauMin + 1; tau <= tauMax; tau++) {
        if (cmnd[tau] < cmnd[best]) {
          best = tau;
        }
      }
    }

    // Parabolic interpolation around the minimum.
    const a = cmnd[best - 1];
    const b = cmnd[best];
    const c = cmnd[best + 1];
    const denominator = a - 2 * b + c;
    let shift = 0;
    if (denominator > 1e-12) {
      shift = Math.max(-1, Math.min(1, (0.5 * (a - c)) / denominator));
    }
    const minimum = b - 0.25 * (a - c) * shift;
    const frequency = this.sampleRate / (best + shift);
    return {
      frequency,
      midi: frequencyToMidi(frequency),
      clarity: Math.max(0, Math.min(1, 1 - minimum)),
    };
  }
}
