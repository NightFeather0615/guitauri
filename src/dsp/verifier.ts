import type { Frame } from "./analyzer";
import { oddHarmonicShare, type SpectralPeaks } from "./chroma";

/** Thresholds that decide whether a frame shows the expected notes. */
export interface VerifierOptions {
  /** Allowed deviation of a single note, in cents. */
  toleranceCents: number;
  /** Minimum periodicity for a single note to count. */
  minClarity: number;
  /** Minimum share of odd harmonics for a single note to count. */
  minOddShare: number;
  /**
   * Minimum strength of each checked note, relative to the strongest
   * spectral peak.
   */
  chordMinEvidence: number;
  /** Maximum share of energy that no expected chord note explains. */
  chordMaxUnexplained: number;
  /**
   * Maximum strength of a single partial that no expected chord note
   * explains, relative to the strongest spectral peak.
   */
  chordMaxForeign: number;
  /** Minimum growth of a single note's fundamental across an attack. */
  noteMinRise: number;
  /**
   * How far a harmonic must stand above the noise around it to count as
   * part of a note, when a single note is judged from the spectrum.
   */
  harmonicMinProminence: number;
  /**
   * Time in seconds after an attack before the spectrum is judged. Until
   * then the attack blurs it, and neighbouring notes look present.
   */
  settle: number;
  /** Consecutive matching hops needed to accept. */
  stableFrames: number;
  /** Hops quieter than this level in dBFS never match or count as attacks. */
  gateDb: number;
  /**
   * Whether a chord passes although some of its strings do not sound. It
   * then takes its lowest note, in whichever octave, and half of its other
   * notes, and no string may sound a fret off.
   */
  lenientChords: boolean;
}

export const DEFAULT_VERIFIER_OPTIONS: VerifierOptions = {
  toleranceCents: 50,
  minClarity: 0.8,
  minOddShare: 0.15,
  chordMinEvidence: 0.08,
  chordMaxUnexplained: 0.15,
  chordMaxForeign: 0.1,
  noteMinRise: 1.2,
  harmonicMinProminence: 8,
  settle: 0.12,
  stableFrames: 3,
  gateDb: -55,
  lenientChords: false,
};

/** The notes expected at one step, as MIDI note numbers. */
export interface Target {
  pitches: readonly number[];
  /**
   * Whether the score asks for the notes to begin without a pluck: by a
   * hammer-on, a pull-off or a slide.
   */
  legato?: boolean;
}

/** Highest partial of an expected note that may explain a spectral peak. */
const MAX_HARMONIC = 10;

/** Lowest note of a guitar in standard tuning: E2. */
const LOWEST_STRING = 40;

/**
 * Frequency in Hz below which a lone partial is not taken for a wrong note.
 * A strum also knocks on the guitar, and its body answers down there. A
 * string that low gives itself away by its overtones.
 */
const FOREIGN_FLOOR = 100;

/**
 * Growth across a strum that makes a partial part of it. What sounded as
 * loudly before was not strummed: a string still ringing from the chord
 * before, or the hum of a pickup.
 */
const FOREIGN_RISE = 1.3;

/**
 * How far from an expected note, in semitones, a partial that no expected
 * note explains is taken for that note on the wrong fret.
 */
const MISPLACED_REACH = 1.5;

/** Frequency in Hz of a MIDI note. */
export function frequencyOf(pitch: number): number {
  return 440 * 2 ** ((pitch - 69) / 12);
}

/**
 * How far a peak may sit from where it is expected, in Hz: 40 cents, but at
 * least 0.6 bins, because low peaks cannot be located more precisely.
 */
function toleranceAt(frequency: number, binHz: number): number {
  return Math.max(frequency * (2 ** (40 / 1200) - 1), 0.6 * binHz);
}

/** Tells whether `frequency` is a partial of a note at `fundamental`. */
export function isPartialOf(
  frequency: number,
  fundamental: number,
  binHz: number,
): boolean {
  const harmonic = Math.round(frequency / fundamental);
  return (
    harmonic >= 1 &&
    harmonic <= MAX_HARMONIC &&
    Math.abs(frequency - harmonic * fundamental) <=
      toleranceAt(frequency, binHz)
  );
}

/** A {@link Target} with everything precomputed for matching frames. */
export interface CompiledTarget {
  /** Expected MIDI notes, low to high, without duplicates. */
  pitches: number[];
  /** Whether the notes are expected to begin without a pluck. */
  legato: boolean;
  /**
   * For each pitch, whether its fundamental proves the note is sounding.
   *
   * It does not when the fundamental coincides with an overtone of a lower
   * expected note, such as an octave double. Those notes cannot be told
   * apart from one microphone and are assumed to be played.
   */
  checkable: boolean[];
  /**
   * Notes below the lowest expected one that are let pass: expected notes an
   * octave or two down, as far as a guitar reaches. A strum that catches one
   * more bass string, such as the open A under a D chord, still sounds the
   * chord.
   */
  tolerated: number[];
  /**
   * The pitches by the note they are, whatever the octave, as indices into
   * `pitches`: first those of the lowest note, then the others from the
   * lowest up. This is what a chord judged leniently is asked for.
   */
  classes: number[][];
}

export function compileTarget(target: Target): CompiledTarget {
  const pitches = [...new Set(target.pitches)].sort((a, b) => a - b);
  const checkable = pitches.map((pitch, i) => {
    const frequency = frequencyOf(pitch);
    // Compiled without knowing the bin spacing; 40 cents decides here.
    return !pitches
      .slice(0, i)
      .some((lower) => isPartialOf(frequency, frequencyOf(lower), 0));
  });
  const tolerated = new Set<number>();
  for (const pitch of pitches) {
    for (let lower = pitch - 12; lower >= LOWEST_STRING; lower -= 12) {
      if (lower < pitches[0]) {
        tolerated.add(lower);
      }
    }
  }
  const classes = new Map<number, number[]>();
  pitches.forEach((pitch, i) => {
    const members = classes.get(pitch % 12) ?? [];
    members.push(i);
    classes.set(pitch % 12, members);
  });
  return {
    pitches,
    legato: target.legato ?? false,
    checkable,
    tolerated: [...tolerated].sort((a, b) => a - b),
    classes: [...classes.values()],
  };
}

/**
 * Index of the strongest peak within `tolerance` Hz of `frequency`, or -1.
 * The tolerance defaults to {@link toleranceAt}.
 */
function findPeak(
  peaks: SpectralPeaks,
  frequency: number,
  tolerance = toleranceAt(frequency, peaks.binHz),
): number {
  let best = -1;
  for (let i = 0; i < peaks.frequencies.length; i++) {
    if (
      Math.abs(peaks.frequencies[i] - frequency) <= tolerance &&
      (best < 0 || peaks.amplitudes[i] > peaks.amplitudes[best])
    ) {
      best = i;
    }
  }
  return best;
}

/** Largest amplitude among the peaks at `frequency`, or 0. */
export function peakAt(peaks: SpectralPeaks, frequency: number): number {
  const index = findPeak(peaks, frequency);
  return index < 0 ? 0 : peaks.amplitudes[index];
}

/** Largest amplitude among the peaks of `before` at `frequency`, or 0. */
export function levelBefore(
  before: PeakSnapshot | null,
  frequency: number,
  binHz: number,
): number {
  if (before === null) {
    return 0;
  }
  const tolerance = toleranceAt(frequency, binHz);
  let level = 0;
  for (let i = 0; i < before.frequencies.length; i++) {
    if (Math.abs(before.frequencies[i] - frequency) <= tolerance) {
      level = Math.max(level, before.amplitudes[i]);
    }
  }
  return level;
}

/** What the spectrum says about a chord target. */
export interface ChordEvidence {
  /**
   * Strength of each pitch's fundamental relative to the strongest peak or
   * the given reference, or null for pitches that cannot be checked.
   */
  strengths: (number | null)[];
  /** Share of the peak energy that no expected note explains, 0 to 1. */
  unexplained: number;
  /**
   * Strength of the strongest partial that no expected note explains and
   * that the strum brought, measured like `strengths`. This is what a wrong
   * note looks like when it replaces one that cannot be checked: the open
   * first string in place of the G on its third fret, in a G chord that has
   * the same G an octave lower.
   */
  foreign: number;
  /**
   * For each entry of the target's `classes`, the strength of the strongest
   * fundamental among its pitches, measured like `strengths`. Null where
   * none of them can be checked.
   *
   * The lowest note counts in any octave, also where a lower string of the
   * same note would explain it: either way that note sounds. The others
   * count only by pitches that can be checked, or the overtones of a lone
   * bass string would pass for the notes above it.
   */
  classStrengths: (number | null)[];
  /**
   * Like `foreign`, but only of partials next to an expected note: what a
   * string sounds with the finger a fret off, or the third that makes the
   * chord minor where it should be major.
   */
  misplaced: number;
}

/** The spectral peaks of an earlier hop. */
export interface PeakSnapshot {
  frequencies: number[];
  amplitudes: number[];
}

/**
 * Looks for each expected note of a chord in the spectral peaks.
 *
 * This verifies rather than transcribes: it only asks whether the notes the
 * score calls for are there, and whether much else is.
 *
 * `reference` is the amplitude the notes are measured against when it
 * exceeds the strongest peak present: the loudest peak since the strum.
 * `before` holds the peaks from just before the strum, if known.
 */
export function chordEvidence(
  peaks: SpectralPeaks,
  target: CompiledTarget,
  reference = 0,
  before: PeakSnapshot | null = null,
): ChordEvidence {
  const fundamentals = target.pitches.map(frequencyOf);
  // A tolerated bass note explains its partials as far as its fundamental
  // outweighs them. Without the fundamental, a partial is something else:
  // the B that an open second string adds to a C chord is not the third
  // partial of a low E that nobody played.
  const basses = target.tolerated.map(frequencyOf);
  const bassLevels = basses.map((bass) => peakAt(peaks, bass));
  const found = new Float32Array(fundamentals.length);
  let strongest = reference;
  let total = 0;
  let unexplained = 0;
  let foreign = 0;
  let misplaced = 0;
  for (let i = 0; i < peaks.frequencies.length; i++) {
    const frequency = peaks.frequencies[i];
    const amplitude = peaks.amplitudes[i];
    strongest = Math.max(strongest, amplitude);
    total += amplitude;
    let explained = false;
    for (let n = 0; n < fundamentals.length; n++) {
      if (!isPartialOf(frequency, fundamentals[n], peaks.binHz)) {
        continue;
      }
      explained = true;
      const tolerance = toleranceAt(frequency, peaks.binHz);
      if (Math.abs(frequency - fundamentals[n]) <= tolerance) {
        found[n] = Math.max(found[n], amplitude);
      }
    }
    explained ||= basses.some(
      (bass, n) =>
        bassLevels[n] >= amplitude && isPartialOf(frequency, bass, peaks.binHz),
    );
    if (!explained) {
      unexplained += amplitude;
      if (
        frequency >= FOREIGN_FLOOR &&
        amplitude > Math.min(foreign, misplaced) &&
        amplitude >= FOREIGN_RISE * levelBefore(before, frequency, peaks.binHz)
      ) {
        foreign = Math.max(foreign, amplitude);
        if (
          fundamentals.some(
            (fundamental) =>
              Math.abs(12 * Math.log2(frequency / fundamental)) <= MISPLACED_REACH,
          )
        ) {
          misplaced = Math.max(misplaced, amplitude);
        }
      }
    }
  }
  return {
    strengths: target.pitches.map((_, n) =>
      target.checkable[n] ? (strongest > 0 ? found[n] / strongest : 0) : null,
    ),
    unexplained: total > 0 ? unexplained / total : 1,
    foreign: strongest > 0 ? foreign / strongest : 0,
    misplaced: strongest > 0 ? misplaced / strongest : 0,
    classStrengths: target.classes.map((members, n) => {
      const counted = n === 0 ? members : members.filter((i) => target.checkable[i]);
      if (counted.length === 0) {
        return null;
      }
      const loudest = Math.max(...counted.map((i) => found[i]));
      return strongest > 0 ? loudest / strongest : 0;
    }),
  };
}

/**
 * Whether enough of a chord sounds for one judged leniently: its lowest
 * note, and half of its other notes that can be checked.
 */
function soundsInPart(evidence: ChordEvidence, least: number): boolean {
  const [bass, ...others] = evidence.classStrengths;
  const known = others.filter((strength) => strength !== null);
  const there = known.filter((strength) => strength >= least).length;
  return bass !== null && bass >= least && there >= Math.ceil(known.length / 2);
}

/**
 * Tells whether the evidence shows the chord it was gathered for.
 *
 * `misplacedSince` is for a chord judged leniently: the strongest
 * `misplaced` partial since the strum had {@link LENIENT_SETTLE} to die
 * down, or null before that. Where a string is let off for not sounding, it
 * must not get away with sounding the wrong fret, or D major would pass for
 * D minor. So nothing next to a note of the chord may be as loud as a note
 * of the chord has to be.
 */
export function chordPasses(
  evidence: ChordEvidence,
  options: VerifierOptions,
  misplacedSince: number | null = null,
): boolean {
  if (
    evidence.unexplained > options.chordMaxUnexplained ||
    evidence.foreign > options.chordMaxForeign
  ) {
    return false;
  }
  const least = options.chordMinEvidence;
  if (evidence.strengths.every((strength) => strength === null || strength >= least)) {
    return true;
  }
  return (
    options.lenientChords &&
    misplacedSince !== null &&
    misplacedSince < least &&
    soundsInPart(evidence, least)
  );
}

/**
 * Tells whether `frame` shows the notes of `target`.
 *
 * A single note is checked by monophonic pitch, confirmed by its odd
 * harmonics. Several notes are checked one by one in the spectrum.
 */
export function frameMatches(
  frame: Frame,
  target: CompiledTarget,
  options: VerifierOptions,
  reference = 0,
  before: PeakSnapshot | null = null,
): boolean {
  if (frame.rmsDb < options.gateDb || target.pitches.length === 0) {
    return false;
  }
  if (target.pitches.length > 1) {
    return chordPasses(chordEvidence(frame.peaks, target, reference, before), options);
  }
  const pitch = frame.pitch;
  return (
    pitch !== null &&
    pitch.clarity >= options.minClarity &&
    Math.abs(pitch.midi - target.pitches[0]) <= options.toleranceCents / 100 &&
    oddHarmonicShare(frame.peaks, pitch.frequency) >= options.minOddShare
  );
}

/** Lower notes with an overtone on the expected fundamental, as divisors. */
const SUBHARMONICS = [2, 3, 4, 5];

/** Lowest fundamental in Hz that a lower note is assumed to have. */
const LOWEST_NOTE = 60;

/** Hops of history from which the level before an event is taken. */
const BASELINE_FRAMES = 20;

/** Growth of a partial that proves a note begun without an attack. */
const LEGATO_RISE = 2;

/**
 * Time in seconds after an event during which nothing counts as a note
 * without an attack. The spectrum covers the last 171 ms, so a plucked note
 * keeps growing in it for that long, which would otherwise pass for a
 * second note.
 */
const LEGATO_HOLD = 0.25;

/**
 * Time in seconds for which an attack vouches for a single note. Later, the
 * level before that attack says little about what is happening now.
 */
const ATTACK_WINDOW = 0.6;

/**
 * Time in seconds after a strum within which a chord is judged. A string
 * that hardly sounds should not pass later on, once the others have faded.
 * For the same reason the notes are measured against the loudest peak since
 * the strum settled, not against the loudest one left.
 */
export const CHORD_WINDOW = 0.5;

/**
 * Time in seconds after a strum from which a chord may pass leniently. A
 * string that is stopped thuds, at whatever pitch, and by now that is over;
 * a string on the wrong fret still sounds. On the recordings the first is
 * gone 0.3 s after the strum.
 */
export const LENIENT_SETTLE = 0.34;

/** Harmonics of a note that are looked for in the spectrum. */
const COMB_HARMONICS = 6;

/** Harmonics that must stand out for the spectrum to show a note. */
const COMB_REQUIRED = 3;

/**
 * How far, in cents, a harmonic may sit from an exact multiple of the
 * fundamental. Stiff strings stretch their upper partials a little.
 */
const HARMONIC_CENTS = 20;

/** Bins on each side from which the noise around a harmonic is taken. */
const NOISE_REACH = 16;

/** Time in seconds in which the memory of recent loudness fades to half. */
const LOUDNESS_HALF_LIFE = 5;

/**
 * How loud a plucked note must be, relative to the loudest sound lately. A
 * finger landing on a string sounds the note as well, sometimes with a slap
 * that passes for an attack, but far more quietly than a pluck.
 */
export const PLUCK_SHARE = 0.2;

/**
 * How strong a partial of a lower note must be, relative to the expected
 * fundamental, to give that note away. It is low because a plucked string
 * can carry most of its energy in one overtone: on a low E the third
 * partial, a B, soon outweighs the fundamental.
 */
const LOWER_NOTE_SHARE = 0.2;

/**
 * Partials of a lower note that must appear together to give it away. One
 * alone may be the thump of a pluck, which also puts energy low down.
 */
const LOWER_NOTE_PARTIALS = 2;

/**
 * Largest magnitude of the spectrum around `frequency`.
 *
 * Unlike {@link peakAt} this has no floor, so it can tell a note that was
 * already ringing quietly from one that has just begun.
 *
 * It reaches up to 40 cents to each side, to follow a string that is out of
 * tune, but stays two bins clear of where a partial a semitone away would
 * be. A strong neighbour, such as an open B next to a C, would otherwise
 * leak in and hide the growth. Low down, that leaves just the two bins
 * around the frequency.
 */
function levelAt(peaks: SpectralPeaks, frequency: number): number {
  const bin = frequency / peaks.binHz;
  const reach = (frequency * (2 ** (40 / 1200) - 1)) / peaks.binHz;
  const semitone = (frequency * (2 ** (1 / 12) - 1)) / peaks.binHz;
  const first = Math.min(
    Math.floor(bin),
    Math.max(Math.floor(bin - reach), Math.ceil(bin - semitone + 2)),
  );
  const last = Math.max(
    Math.ceil(bin),
    Math.min(Math.ceil(bin + reach), Math.floor(bin + semitone - 2)),
  );
  let level = 0;
  for (let k = Math.max(0, first); k <= Math.min(peaks.magnitudes.length - 1, last); k++) {
    level = Math.max(level, peaks.magnitudes[k]);
  }
  return level;
}

/**
 * Noise level around `frequency`: the lower quartile of the magnitudes
 * nearby. The quartile, not the mean, so that partials of other ringing
 * strings in the neighbourhood do not count as noise.
 */
function noiseAround(peaks: SpectralPeaks, frequency: number): number {
  const bin = Math.round(frequency / peaks.binHz);
  const nearby: number[] = [];
  const last = Math.min(peaks.magnitudes.length - 1, bin + NOISE_REACH);
  for (let k = Math.max(1, bin - NOISE_REACH); k <= last; k++) {
    if (Math.abs(k - bin) > 2) {
      nearby.push(peaks.magnitudes[k]);
    }
  }
  nearby.sort((a, b) => a - b);
  return nearby[Math.floor(nearby.length / 4)] ?? 0;
}

/** What the spectrum says about a single-note target. */
export interface NoteEvidence {
  /** Strength of the fundamental relative to the strongest peak. */
  strength: number;
  /**
   * Growth of the fundamental: since before the attack when there was one
   * lately, otherwise over the last fifth of a second.
   */
  rise: number;
  /** Whether a lower note appeared that has an overtone on the fundamental. */
  lowerNote: boolean;
  /** Harmonics of the note that stand out of the noise. */
  harmonics: number;
  /** Harmonics that stand out and have grown as well. */
  harmonicsGrown: number;
  /** Harmonics that have to stand out for the note to count. */
  harmonicsNeeded: number;
  /**
   * The note's strongest harmonic relative to the loudest partial heard
   * lately, 0 to 1.
   */
  loudness: number;
  /** The level of the hop relative to the loudest hop lately, 0 to 1. */
  levelShare: number;
}

/** The kind of evidence a step was accepted on. */
export type MatchKind = "pitch" | "spectrum" | "legato" | "chord";

/**
 * What was heard lately, whatever is being waited for.
 *
 * Verifiers that listen to the same stream share one, so that a verifier
 * that has only just begun to listen knows how loud the playing has been.
 */
export class Hearing {
  /** The loudest spectral peak and hop heard lately, fading over time. */
  loudest = 0;
  loudestLevel = 0;
  /** The spectral peaks of the hop before the latest one. */
  before: PeakSnapshot | null = null;

  private latest: PeakSnapshot | null = null;
  private lastTime: number | null = null;

  /** Takes in a frame. A frame that was taken in already changes nothing. */
  update(frame: Frame): void {
    if (frame.time === this.lastTime) {
      return;
    }
    let strongest = 0;
    for (const amplitude of frame.peaks.amplitudes) {
      strongest = Math.max(strongest, amplitude);
    }
    const elapsed = this.lastTime === null ? 0 : frame.time - this.lastTime;
    this.lastTime = frame.time;
    const fade = 0.5 ** (elapsed / LOUDNESS_HALF_LIFE);
    this.loudest = Math.max(strongest, this.loudest * fade);
    this.loudestLevel = Math.max(10 ** (frame.rmsDb / 20), this.loudestLevel * fade);
    this.before = this.latest;
    this.latest = {
      frequencies: [...frame.peaks.frequencies],
      amplitudes: [...frame.peaks.amplitudes],
    };
  }
}

/**
 * Decides when the player has played the current target.
 *
 * A target is accepted after `stableFrames` matching hops. Hearing the right
 * pitch is not enough: open strings ring for seconds, so the expected note
 * is often already sounding before it is played. Every way to match
 * therefore asks for a sign that the note has just begun.
 *
 * -   "pitch": shortly after an attack, the monophonic pitch is the expected
 *     note, and its fundamental is louder than before the attack. A
 *     fundamental too weak to see, as with a low note on a small microphone,
 *     is excused.
 * -   "spectrum": shortly after an attack, the expected fundamental is
 *     present, several of its harmonics stand out of the noise and have
 *     grown together, and no lower note explains them as overtones. This
 *     covers notes played while other strings ring, where monophonic pitch
 *     fails. Several harmonics, because one partial alone also swells when
 *     it beats against a partial of another string.
 * -   "legato": without an attack, the note appears: several harmonics at
 *     least double together. Only where the score asks for a hammer-on, a
 *     pull-off or a slide. Elsewhere a note needs an attack and about the
 *     loudness of the notes before it, because a fretting finger that lands
 *     on a ringing string is a hammer-on too, and would be taken for the
 *     pluck that follows it.
 * -   "chord": shortly after an attack has settled, each checkable note is
 *     present, little else is, and no single partial of another note stands
 *     out.
 */
export class StepVerifier {
  /** Attacks heard since the target became current. */
  onsets = 0;
  /** Time of the latest attack since the target became current. */
  lastOnsetTime: number | null = null;
  /** Spectral evidence for a single-note target. */
  noteEvidence: NoteEvidence | null = null;
  /** How the latest matching frame matched. */
  matchedBy: MatchKind | null = null;

  private target: CompiledTarget | null = null;
  private matchRun = 0;
  /**
   * Frequencies watched for a single-note target: first its own harmonics,
   * then partials of lower notes that the target itself does not have.
   */
  private probes: number[] = [];
  private harmonicCount = 0;
  /** For each possible lower note, the range of its probes. */
  private lowerNotes: [first: number, end: number][] = [];
  private history: Float32Array[] = [];
  private baseline: Float32Array | null = null;
  /**
   * Time of the latest attack or acceptance, also from an earlier step.
   * Nothing counts as a note without an attack shortly after it.
   */
  private lastEvent = -Infinity;
  /**
   * The loudest spectral peak since the latest attack settled, against
   * which the notes of a chord are measured. 0 before that.
   */
  chordReference = 0;
  /**
   * The spectral peaks just before the latest attack. A partial counts as
   * part of a strum only if it grew from there.
   */
  chordBefore: PeakSnapshot | null = null;
  /**
   * The strongest misplaced partial since {@link LENIENT_SETTLE} after the
   * latest attack, measured as the notes of the chord are, or null before.
   */
  chordMisplaced: number | null = null;

  constructor(
    readonly options: VerifierOptions,
    private readonly hearing = new Hearing(),
  ) {}

  /** The current target, for display. */
  get current(): CompiledTarget | null {
    return this.target;
  }

  /**
   * Makes `target` the current one and clears all evidence.
   *
   * `maxFrequency` is the highest frequency the spectrum shows peaks at.
   */
  setTarget(target: Target | null, maxFrequency = 1600): void {
    this.target = target === null ? null : compileTarget(target);
    this.matchRun = 0;
    this.onsets = 0;
    this.lastOnsetTime = null;
    this.chordReference = 0;
    this.chordMisplaced = null;
    this.noteEvidence = null;
    this.matchedBy = null;
    this.history = [];
    this.baseline = null;
    this.probes = [];
    this.harmonicCount = 0;
    this.lowerNotes = [];
    if (this.target === null || this.target.pitches.length !== 1) {
      return;
    }
    const fundamental = frequencyOf(this.target.pitches[0]);
    for (let h = 1; h <= COMB_HARMONICS && fundamental * h <= maxFrequency; h++) {
      this.probes.push(fundamental * h);
    }
    this.harmonicCount = this.probes.length;
    for (const divisor of SUBHARMONICS) {
      const lower = fundamental / divisor;
      if (lower < LOWEST_NOTE) {
        continue;
      }
      // Partials of the lower note that are not partials of the target.
      const first = this.probes.length;
      for (let m = 1; m <= COMB_HARMONICS; m++) {
        const partial = lower * m;
        if (m % divisor !== 0 && partial >= 70 && partial <= maxFrequency) {
          this.probes.push(partial);
        }
      }
      this.lowerNotes.push([first, this.probes.length]);
    }
  }

  /** Feeds one frame; returns true when the current target is accepted. */
  push(frame: Frame): boolean {
    this.hearing.update(frame);
    const target = this.target;
    if (target === null) {
      return false;
    }
    const o = this.options;
    const audible = frame.rmsDb >= o.gateDb;
    let strongest = 0;
    for (const amplitude of frame.peaks.amplitudes) {
      strongest = Math.max(strongest, amplitude);
    }
    const level = 10 ** (frame.rmsDb / 20);
    const levels = Float32Array.from(this.probes, (f) =>
      levelAt(frame.peaks, f),
    );
    // The quietest recent level of each probe, for notes without an attack.
    const quietest = levels.map((level, i) =>
      this.history.reduce((low, past) => Math.min(low, past[i]), level),
    );
    if (frame.onset && audible) {
      // A second trigger within one pluck keeps the levels from before it.
      const retrigger =
        this.lastOnsetTime !== null &&
        frame.time - this.lastOnsetTime < LEGATO_HOLD;
      if (!retrigger || this.baseline === null) {
        // The levels just before the attack. Not the quietest recent ones:
        // partials of ringing strings beat against each other, and a swell
        // from the bottom of a beat would pass for growth.
        this.baseline = this.history.at(-1) ?? levels;
        this.chordBefore = this.hearing.before;
      }
      this.onsets++;
      this.lastOnsetTime = frame.time;
      this.chordReference = 0;
      this.chordMisplaced = null;
      this.lastEvent = frame.time;
      // What rang before the attack proves nothing about what was plucked.
      this.matchRun = 0;
    }
    const seen = this.history.length > 0;
    this.history.push(levels);
    if (this.history.length > BASELINE_FRAMES) {
      this.history.shift();
    }

    const sinceOnset =
      this.lastOnsetTime === null ? Infinity : frame.time - this.lastOnsetTime;
    let kind: MatchKind | null = null;
    if (target.pitches.length > 1) {
      if (sinceOnset >= o.settle && sinceOnset !== Infinity) {
        this.chordReference = Math.max(this.chordReference, strongest);
      }
      if (sinceOnset >= o.settle && sinceOnset <= CHORD_WINDOW && audible) {
        const evidence = chordEvidence(
          frame.peaks,
          target,
          this.chordReference,
          this.chordBefore,
        );
        if (sinceOnset >= LENIENT_SETTLE) {
          this.chordMisplaced = Math.max(this.chordMisplaced ?? 0, evidence.misplaced);
        }
        if (chordPasses(evidence, o, this.chordMisplaced)) {
          kind = "chord";
        }
      }
    } else {
      const attacked = this.baseline !== null && sinceOnset <= ATTACK_WINDOW;
      const evidence = this.weighNote(
        frame,
        levels,
        strongest,
        attacked && this.baseline !== null ? this.baseline : quietest,
        attacked ? o.noteMinRise : LEGATO_RISE,
      );
      evidence.levelShare = level / this.hearing.loudestLevel;
      this.noteEvidence = evidence;
      const present = evidence.strength >= o.chordMinEvidence;
      const pitched = frameMatches(frame, target, o);
      const together = evidence.harmonicsGrown >= evidence.harmonicsNeeded;
      if (attacked) {
        const risen = evidence.rise >= o.noteMinRise;
        if (
          pitched &&
          (risen || !present) &&
          (target.legato || evidence.levelShare >= PLUCK_SHARE)
        ) {
          kind = "pitch";
        } else if (
          sinceOnset >= o.settle &&
          audible &&
          present &&
          risen &&
          together &&
          !evidence.lowerNote &&
          (target.legato || evidence.loudness >= PLUCK_SHARE)
        ) {
          kind = "spectrum";
        }
      } else if (
        target.legato &&
        audible &&
        seen &&
        present &&
        evidence.rise >= LEGATO_RISE &&
        together &&
        (pitched || !evidence.lowerNote) &&
        frame.time - this.lastEvent >= LEGATO_HOLD
      ) {
        kind = "legato";
      }
    }

    if (kind === null) {
      this.matchRun = 0;
    } else {
      this.matchRun++;
      this.matchedBy = kind;
    }
    const accepted = this.matchRun >= o.stableFrames;
    if (accepted) {
      // The accepted note is still growing in the spectrum.
      this.lastEvent = frame.time;
    }
    return accepted;
  }

  /**
   * Weighs the spectrum against the levels in `baseline`. A probe counts as
   * grown when it is `growth` times its baseline.
   */
  private weighNote(
    frame: Frame,
    levels: Float32Array,
    strongest: number,
    baseline: Float32Array,
    growth: number,
  ): NoteEvidence {
    const o = this.options;
    const peaks = frame.peaks;
    const harmonicsNeeded = Math.min(COMB_REQUIRED, Math.max(1, this.harmonicCount));
    if (strongest <= 0) {
      return {
        strength: 0,
        rise: 0,
        lowerNote: false,
        harmonics: 0,
        harmonicsGrown: 0,
        harmonicsNeeded,
        loudness: 0,
        levelShare: 0,
      };
    }
    const grown = (i: number) => levels[i] >= growth * Math.max(baseline[i], 1e-6);
    // A string may be out of tune, which moves all its harmonics by the same
    // share. They are therefore sought at exact multiples of the fundamental
    // that one of them implies, whichever gives the fullest row. Looking near
    // the nominal frequencies instead would let overtones of an unrelated
    // note pass for a row of harmonics.
    //
    // A row without any odd harmonic does not count. A note a fifth lower
    // puts its third, sixth and ninth partials on the second, fourth and
    // sixth of the expected one, but nothing on the first, third and fifth.
    let harmonics = 0;
    let harmonicsGrown = 0;
    let loudestHarmonic = 0;
    for (let anchor = 0; anchor < this.harmonicCount; anchor++) {
      const found = findPeak(peaks, this.probes[anchor]);
      if (found < 0) {
        continue;
      }
      loudestHarmonic = Math.max(loudestHarmonic, peaks.amplitudes[found]);
      const fundamental = peaks.frequencies[found] / (anchor + 1);
      let count = 0;
      let countGrown = 0;
      let odd = false;
      for (let i = 0; i < this.harmonicCount; i++) {
        const frequency = fundamental * (i + 1);
        const tolerance = Math.max(
          frequency * (2 ** (HARMONIC_CENTS / 1200) - 1),
          0.6 * peaks.binHz,
        );
        const index = findPeak(peaks, frequency, tolerance);
        const noise = noiseAround(peaks, frequency);
        if (
          index >= 0 &&
          noise > 0 &&
          peaks.amplitudes[index] >= o.harmonicMinProminence * noise
        ) {
          count++;
          odd ||= i % 2 === 0;
          if (grown(i)) {
            countGrown++;
          }
        }
      }
      if (!odd) {
        continue;
      }
      if (countGrown > harmonicsGrown || (countGrown === harmonicsGrown && count > harmonics)) {
        harmonics = count;
        harmonicsGrown = countGrown;
      }
    }
    const fundamental = peakAt(peaks, this.probes[0]);
    const notable = Math.max(o.chordMinEvidence * strongest, LOWER_NOTE_SHARE * fundamental);
    let lowerNote = false;
    for (const [first, end] of this.lowerNotes) {
      let shown = 0;
      for (let i = first; i < end; i++) {
        if (grown(i) && peakAt(peaks, this.probes[i]) >= notable) {
          shown++;
        }
      }
      lowerNote ||= shown >= Math.min(LOWER_NOTE_PARTIALS, end - first) && shown > 0;
    }
    return {
      strength: fundamental / strongest,
      rise: Math.min(99, levels[0] / Math.max(baseline[0], 1e-6)),
      lowerNote,
      harmonics,
      harmonicsGrown,
      harmonicsNeeded,
      loudness:
        this.hearing.loudest > 0 ? loudestHarmonic / this.hearing.loudest : 0,
      levelShare: 0,
    };
  }
}
