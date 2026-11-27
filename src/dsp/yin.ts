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
  }

  /** Estimates the pitch of the last `bufferSize` samples of `input`. */
  detect(input: Float32Array): PitchEstimate | null {
    const offset = input.length - this.bufferSize;
    if (offset < 0) {
      throw new Error("Input is shorter than the YIN buffer");
    }
    const { cmnd, tauMax, tauMin, integration } = this;
    const last = tauMax + 1;

    // Cumulative mean normalized difference function.
    cmnd[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= last; tau++) {
      let sum = 0;
      for (let j = 0; j < integration; j++) {
        const delta = input[offset + j] - input[offset + j + tau];
        sum += delta * delta;
      }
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
