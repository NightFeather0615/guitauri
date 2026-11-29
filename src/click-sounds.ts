// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The sounds of the metronome that come from StemDeck.
 *
 * This table is taken from StemDeck, `static/js/clickSounds.js` at commit
 * 09f78558aaa25dba4499b135e10ada0d1c6bd9cd:
 * https://github.com/stemdeckapp/stemdeck
 *
 * StemDeck is free software under the GNU Affero General Public License,
 * version 3 only. So is this file, unlike the rest of Guitauri: see
 * `LICENSES/AGPL-3.0-only.txt` and the section on the licence in the README.
 *
 * Changed for Guitauri on 2026-11-30: written as TypeScript, and the `kind`
 * and the `label` of each sound left out, as all of them are synthesized
 * and Guitauri names them in its own catalogues. The numbers are as they
 * were.
 *
 * How a part is meant to sound, as StemDeck renders it: it rises from the
 * floor to its `peak` within `attack` seconds and is back at the floor
 * `decay` seconds after it began, along an exponential curve each way. A
 * sine may glide from `freq` to `freqEnd` within `sweep` seconds. Noise is
 * drawn from `seed` and passed through a band-pass filter around `center`
 * Hz, as sharp as `q`. The parts of a voice are added up and scaled by the
 * `gain` of their sound.
 */
import type { ClickPart } from "./metronome";

/** A sound as StemDeck's table has it. */
export interface StemDeckSound {
  id: string;
  /** How loud it is against the other sounds, so that they seem alike. */
  gain: number;
  /** What sounds on the first beat of a bar, of a group within it, and on any other. */
  voices: Record<"accent" | "group" | "beat", readonly ClickPart[]>;
}

export const STEMDECK_CLICK_SOUNDS: {
  version: number;
  /** The id of the sound that is used unless another is chosen. */
  default: string;
  /** The level that a part rises from and dies away to. */
  floor: number;
  presets: readonly StemDeckSound[];
} = {
  version: 1,
  default: "classic",
  floor: 0.0001,
  presets: [
    {
      id: "classic",
      gain: 1.0,
      voices: {
        accent: [{ type: "sine", freq: 1500, attack: 0.001, decay: 0.035, peak: 1.0 }],
        group: [{ type: "sine", freq: 1225, attack: 0.001, decay: 0.035, peak: 0.85 }],
        beat: [{ type: "sine", freq: 1000, attack: 0.001, decay: 0.035, peak: 0.7 }],
      },
    },
    {
      id: "woodblock",
      gain: 0.708,
      voices: {
        accent: [
          { type: "sine", freq: 1250, attack: 0.0005, decay: 0.07, peak: 1.0 },
          { type: "sine", freq: 3400, attack: 0.0005, decay: 0.03, peak: 0.3 },
          { type: "noise", center: 4000, q: 1.0, seed: 1250, attack: 0.0003, decay: 0.006, peak: 0.6 },
        ],
        group: [
          { type: "sine", freq: 1060, attack: 0.0005, decay: 0.07, peak: 0.85 },
          { type: "sine", freq: 2890, attack: 0.0005, decay: 0.03, peak: 0.26 },
          { type: "noise", center: 3500, q: 1.0, seed: 1060, attack: 0.0003, decay: 0.006, peak: 0.5 },
        ],
        beat: [
          { type: "sine", freq: 900, attack: 0.0005, decay: 0.07, peak: 0.7 },
          { type: "sine", freq: 2450, attack: 0.0005, decay: 0.03, peak: 0.21 },
          { type: "noise", center: 3000, q: 1.0, seed: 900, attack: 0.0003, decay: 0.006, peak: 0.42 },
        ],
      },
    },
    {
      id: "rimshot",
      gain: 0.902,
      voices: {
        accent: [
          { type: "noise", center: 3000, q: 0.9, seed: 3000, attack: 0.0005, decay: 0.08, peak: 0.75 },
          { type: "sine", freq: 680, freqEnd: 500, sweep: 0.02, attack: 0.0005, decay: 0.06, peak: 0.7 },
          { type: "sine", freq: 2100, attack: 0.0005, decay: 0.05, peak: 0.45 },
        ],
        group: [
          { type: "noise", center: 2400, q: 0.9, seed: 2400, attack: 0.0005, decay: 0.075, peak: 0.64 },
          { type: "sine", freq: 610, freqEnd: 450, sweep: 0.02, attack: 0.0005, decay: 0.055, peak: 0.6 },
          { type: "sine", freq: 1920, attack: 0.0005, decay: 0.045, peak: 0.38 },
        ],
        beat: [
          { type: "noise", center: 1900, q: 0.9, seed: 1900, attack: 0.0005, decay: 0.07, peak: 0.53 },
          { type: "sine", freq: 560, freqEnd: 420, sweep: 0.02, attack: 0.0005, decay: 0.05, peak: 0.49 },
          { type: "sine", freq: 1750, attack: 0.0005, decay: 0.04, peak: 0.32 },
        ],
      },
    },
    {
      id: "soft",
      gain: 0.55,
      voices: {
        accent: [
          { type: "sine", freq: 880, attack: 0.006, decay: 0.14, peak: 1.0 },
          { type: "sine", freq: 1760, attack: 0.006, decay: 0.08, peak: 0.12 },
        ],
        group: [
          { type: "sine", freq: 762, attack: 0.006, decay: 0.14, peak: 0.85 },
          { type: "sine", freq: 1524, attack: 0.006, decay: 0.08, peak: 0.1 },
        ],
        beat: [
          { type: "sine", freq: 660, attack: 0.006, decay: 0.14, peak: 0.7 },
          { type: "sine", freq: 1320, attack: 0.006, decay: 0.08, peak: 0.085 },
        ],
      },
    },
    {
      id: "cowbell",
      gain: 0.603,
      voices: {
        accent: [
          { type: "sine", freq: 700, attack: 0.001, decay: 0.15, peak: 0.6 },
          { type: "sine", freq: 1050, attack: 0.001, decay: 0.15, peak: 0.6 },
          { type: "sine", freq: 2100, attack: 0.001, decay: 0.06, peak: 0.2 },
          { type: "sine", freq: 3150, attack: 0.001, decay: 0.04, peak: 0.15 },
        ],
        group: [
          { type: "sine", freq: 627, attack: 0.001, decay: 0.15, peak: 0.51 },
          { type: "sine", freq: 943, attack: 0.001, decay: 0.15, peak: 0.51 },
          { type: "sine", freq: 1881, attack: 0.001, decay: 0.06, peak: 0.17 },
          { type: "sine", freq: 2829, attack: 0.001, decay: 0.04, peak: 0.13 },
        ],
        beat: [
          { type: "sine", freq: 562, attack: 0.001, decay: 0.15, peak: 0.42 },
          { type: "sine", freq: 845, attack: 0.001, decay: 0.15, peak: 0.42 },
          { type: "sine", freq: 1686, attack: 0.001, decay: 0.06, peak: 0.14 },
          { type: "sine", freq: 2535, attack: 0.001, decay: 0.04, peak: 0.1 },
        ],
      },
    },
  ],
};
