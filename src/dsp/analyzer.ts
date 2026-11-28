import {
  ChromaAnalyzer,
  type ChromaOptions,
  type SpectralPeaks,
} from "./chroma";
import { OnsetDetector, type OnsetOptions } from "./onset";
import { type PitchEstimate, YinDetector } from "./yin";

/** Features of one hop of audio. */
export interface Frame {
  /** Time in seconds at the end of this hop. */
  time: number;
  /** Level of the hop in dBFS. */
  rmsDb: number;
  /** Whether a note attack starts in this hop. */
  onset: boolean;
  /**
   * How far the spectrum rose in this hop, relative to what was there: 0
   * while strings only ring, 1 when as much came new as there was. An
   * attack is where it passes a threshold; strums are heard by it as well.
   */
  flux: number;
  /**
   * Monophonic pitch, or null when the hop is too quiet.
   *
   * It is worked out when it is first asked for, because it costs several
   * times what everything else here does and chords are judged without it.
   * That has to be before the next hop is pushed: afterwards the samples
   * are gone, and asking for the first time is an error.
   */
  readonly pitch: PitchEstimate | null;
  /**
   * Pitch class profile (index 0 is C), summing to 1, or all zeros.
   *
   * The array is reused between frames; copy it to keep it.
   */
  chroma: Float32Array;
  /** Spectral peaks behind `chroma`; reused between frames as well. */
  peaks: SpectralPeaks;
}

/** Tunable parameters of {@link Analyzer}. */
export interface AnalyzerOptions {
  /** Hops quieter than this level in dBFS skip pitch detection. */
  gateDb: number;
  /** The pitch class profile is recomputed every this many hops. */
  chromaInterval: number;
  chroma: Partial<ChromaOptions>;
  onset: Partial<OnsetOptions>;
}

export const DEFAULT_ANALYZER_OPTIONS: AnalyzerOptions = {
  gateDb: -60,
  chromaInterval: 1,
  chroma: {},
  onset: {},
};

/** Sample rate the window sizes below are written for. */
const REFERENCE_RATE = 48000;

/**
 * Turns a stream of audio hops into {@link Frame}s.
 *
 * Window sizes are scaled by a power of two to the sample rate, so that they
 * cover about the same time at 44.1, 96 or 192 kHz: an 11 ms hop, 43 ms for
 * pitch, 21 ms for attacks and 171 ms for the spectrum.
 */
export class Analyzer {
  readonly sampleRate: number;
  readonly hopSize: number;
  private readonly options: AnalyzerOptions;
  private readonly history: Float32Array;
  private readonly yin: YinDetector;
  private readonly chroma: ChromaAnalyzer;
  private readonly onset: OnsetDetector;
  private readonly chromaOut = new Float32Array(12);
  private hops = 0;

  constructor(sampleRate: number, options: Partial<AnalyzerOptions> = {}) {
    this.options = { ...DEFAULT_ANALYZER_OPTIONS, ...options };
    this.sampleRate = sampleRate;
    const scale = 2 ** Math.round(Math.log2(sampleRate / REFERENCE_RATE));
    this.hopSize = 512 * scale;
    this.yin = new YinDetector(sampleRate, { bufferSize: 2048 * scale });
    this.chroma = new ChromaAnalyzer(sampleRate, {
      fftSize: 8192 * scale,
      ...this.options.chroma,
    });
    this.onset = new OnsetDetector(sampleRate, this.hopSize, {
      fftSize: 1024 * scale,
      ...this.options.onset,
    });
    this.history = new Float32Array(
      Math.max(this.chroma.fftSize, this.yin.bufferSize),
    );
  }

  /** Relative spectral rise of the most recent hop, for display. */
  get flux(): number {
    return this.onset.lastFlux;
  }

  /** Consumes exactly `hopSize` samples and returns their features. */
  push(block: Float32Array): Frame {
    if (block.length !== this.hopSize) {
      throw new Error(`Expected ${this.hopSize} samples, got ${block.length}`);
    }
    const h = this.history;
    h.copyWithin(0, this.hopSize);
    h.set(block, h.length - this.hopSize);
    this.hops++;

    let energy = 0;
    for (let i = 0; i < block.length; i++) {
      energy += block[i] * block[i];
    }
    const rmsDb = 10 * Math.log10(energy / block.length + 1e-12);

    const onset = this.onset.process(h);
    if (this.hops % this.options.chromaInterval === 0) {
      this.chroma.process(h, this.chromaOut);
    }
    const hop = this.hops;
    let pitch: PitchEstimate | null = null;
    let known = rmsDb <= this.options.gateDb;
    const detect = (): PitchEstimate | null => {
      if (this.hops !== hop) {
        throw new Error("The pitch of a frame was first asked for after the next hop");
      }
      return this.yin.detect(h);
    };
    return {
      time: (this.hops * this.hopSize) / this.sampleRate,
      rmsDb,
      onset,
      flux: this.onset.lastFlux,
      get pitch() {
        if (!known) {
          pitch = detect();
          known = true;
        }
        return pitch;
      },
      chroma: this.chromaOut,
      peaks: this.chroma.peaks,
    };
  }
}
