/**
 * Makes audio slower or faster without changing its pitch.
 *
 * It is cut into short overlapping pieces that are laid down again further
 * apart, or closer together. A piece is not taken from exactly where the new
 * pace would have it, but from where, within a few milliseconds of that, it
 * goes on most like the piece before it did: otherwise the waves of the two
 * would cancel where they overlap, and a held note would flutter. (This is
 * known as WSOLA, for waveform similarity overlap-add.)
 *
 * What it keeps: pitch, and where things are in time, to within the few
 * milliseconds a piece may be moved. What it costs: a hard attack that falls
 * where two pieces overlap is heard a little smeared, and the more so the
 * slower.
 */

/** Seconds a piece is long. Two of them overlap by half. */
const PIECE = 0.04;

/** Seconds a piece may be taken from before or after where the pace has it. */
const REACH = 0.012;

/** Every how many samples are looked at to find where a piece fits, coarsely and then finely. */
const COARSE = 8;
const FINE = 2;

/**
 * Stretches audio bit by bit, so that whoever asks for it can let other
 * things happen in between.
 */
export class Stretch {
  /** The stretched audio, one array per channel; filled as far as `done` says. */
  readonly output: Float32Array[];

  private readonly size: number;
  private readonly hop: number;
  private readonly reach: number;
  private readonly window: Float32Array;
  /** All channels added up: what the fit of a piece is judged by. */
  private readonly mono: Float32Array;
  private frame = 0;
  private readonly frames: number;
  /** Where the piece before was taken from. */
  private last = 0;

  /**
   * `factor` is how many times as long the audio becomes: 1.25 for four
   * fifths of the speed.
   */
  constructor(
    private readonly input: readonly Float32Array[],
    sampleRate: number,
    private readonly factor: number,
  ) {
    const length = input[0]?.length ?? 0;
    this.size = 2 * Math.round((PIECE * sampleRate) / 2);
    this.hop = this.size / 2;
    this.reach = Math.round(REACH * sampleRate);
    this.window = Float32Array.from({ length: this.size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.size));
    this.mono = new Float32Array(length);
    for (const channel of input) {
      for (let i = 0; i < length; i++) {
        this.mono[i] += channel[i];
      }
    }
    const stretched = Math.round(length * factor);
    this.output = input.map(() => new Float32Array(stretched));
    this.frames = length < this.size ? 0 : Math.ceil(stretched / this.hop) + 1;
  }

  get done(): boolean {
    return this.frame >= this.frames;
  }

  /** The share of the audio that is stretched, 0 to 1. */
  get progress(): number {
    return this.frames === 0 ? 1 : Math.min(1, this.frame / this.frames);
  }

  /**
   * How like what should follow the piece before the input at `at` is, by
   * every `step`th sample: their product, summed, over how loud the input is
   * there.
   */
  private fit(at: number, follows: number, step: number): number {
    const x = this.mono;
    let product = 0;
    let energy = 0;
    for (let i = 0; i < this.size; i += step) {
      const sample = x[at + i];
      product += sample * x[follows + i];
      energy += sample * sample;
    }
    return energy > 0 ? product / Math.sqrt(energy) : 0;
  }

  /** Stretches about `seconds` more of the output. Returns whether it is all there. */
  step(seconds: number, sampleRate: number): boolean {
    const until = Math.min(this.frames, this.frame + Math.max(1, Math.ceil((seconds * sampleRate) / this.hop)));
    const last = this.mono.length - this.size;
    for (; this.frame < until; this.frame++) {
      // One piece is laid down a hop before the output begins, so that the
      // first samples have their two pieces as all the others do.
      const out = (this.frame - 1) * this.hop;
      // It is the middle of a piece, where it is loudest, that is taken
      // from where the pace has it. Going by its beginning would bring every
      // attack early, by the more the slower.
      const ideal = Math.max(0, Math.min(last, Math.round((out + this.hop) / this.factor - this.hop)));
      let at = ideal;
      const follows = this.last + this.hop;
      if (this.frame > 0 && follows <= last) {
        const from = Math.max(0, ideal - this.reach);
        const to = Math.min(last, ideal + this.reach);
        if (follows >= from && follows <= to) {
          // What would follow anyway lies within reach: nothing fits better.
          at = follows;
        } else {
          let best = -Infinity;
          for (let candidate = from; candidate <= to; candidate += COARSE) {
            const value = this.fit(candidate, follows, COARSE);
            if (value > best) {
              best = value;
              at = candidate;
            }
          }
          const near = at;
          best = -Infinity;
          for (let candidate = Math.max(from, near - COARSE); candidate <= Math.min(to, near + COARSE); candidate++) {
            const value = this.fit(candidate, follows, FINE);
            if (value > best) {
              best = value;
              at = candidate;
            }
          }
        }
      }
      this.last = at;
      for (let channel = 0; channel < this.input.length; channel++) {
        const x = this.input[channel];
        const y = this.output[channel];
        const first = Math.max(0, -out);
        const end = Math.min(this.size, y.length - out);
        for (let i = first; i < end; i++) {
          y[out + i] += x[at + i] * this.window[i];
        }
      }
    }
    return this.done;
  }
}

/** Stretches all of some audio at once. */
export function stretch(input: readonly Float32Array[], sampleRate: number, factor: number): Float32Array[] {
  if (factor === 1) {
    return input.map((channel) => channel.slice());
  }
  const stretching = new Stretch(input, sampleRate, factor);
  while (!stretching.step(10, sampleRate)) {
    // Until it is all there.
  }
  return stretching.output;
}
