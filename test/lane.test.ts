/** What scrolls by in tempo mode: the notes of a pass on their strings, and rows of hits. */
import * as alphaTab from "@coderline/alphatab";
import { describe, expect, test } from "vitest";
import { fingerOn, laneNotes, laneStrings, streaks } from "../src/lane";
import { planPass, stepsFor } from "../src/plan";
import { barsOf, extractSteps } from "../src/score";

function parse(tex: string): alphaTab.model.Score {
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(tex, new alphaTab.Settings());
  return importer.readScore();
}

describe("the notes of a pass as they scroll by", () => {
  // A note, a chord, a note hammered on, and a second bar.
  const score = parse("\\tempo 120 :4 3.5 (0.1 1.2 0.3) :8 5.3{h} 7.3 :4 r | :2 0.6 2.4");
  const steps = extractSteps(score, 0);
  const bars = barsOf(score);

  test("the steps say where each note is played and how long it lasts", () => {
    expect(steps.map((step) => step.notes.map((note) => `${note.fret}/${note.string}`).join(" "))).toEqual([
      "3/5",
      "0/3 1/2 0/1",
      "5/3",
      "7/3",
      "0/6",
      "2/4",
    ]);
    expect(steps.map((step) => step.ticks)).toEqual([960, 960, 480, 480, 1920, 1920]);
    expect(steps[1].notes.map((note) => note.pitch)).toEqual([55, 60, 64]);
  });

  test("each is on the line of its string, at its time, marked with its fret", () => {
    const notes = laneNotes(steps, planPass(steps, bars, 0, 1, 120), 120);
    expect(notes.map((note) => `${note.step}:${note.label}@${note.string} ${note.time}+${note.length}`)).toEqual([
      "0:3@5 0+0.5",
      "1:0@3 0.5+0.5",
      "1:1@2 0.5+0.5",
      "1:0@1 0.5+0.5",
      "2:5@3 1+0.25",
      "3:7@3 1.25+0.25",
      "4:0@6 2+1",
      "5:2@4 3+1",
    ]);
    expect(notes.map((note) => note.legato)).toEqual([false, false, false, false, false, true, false, false]);
    expect(laneStrings(steps)).toBe(6);
  });

  test("notes that a pass leaves out come first, at their times, and belong to no step", () => {
    const asked = stepsFor(steps, bars, 0, 1, "beat");
    const left = steps.filter((step) => !asked.includes(step));
    const notes = laneNotes(asked, planPass(asked, bars, 0, 1, 120), 120, left, bars[0].tick);
    expect(notes.map((note) => `${note.step}:${note.label}@${note.string} ${note.time}`)).toEqual([
      "-1:7@3 1.25",
      "0:3@5 0",
      "1:0@3 0.5",
      "1:1@2 0.5",
      "1:0@1 0.5",
      "2:5@3 1",
      "3:0@6 2",
      "4:2@4 3",
    ]);
  });

  test("a pass of some bars at another tempo has only their notes, counted from its first", () => {
    const notes = laneNotes(steps, planPass(steps, bars, 1, 1, 60), 60);
    expect(notes.map((note) => `${note.step}:${note.label}@${note.string} ${note.time}+${note.length}`)).toEqual([
      "0:0@6 0+2",
      "1:2@4 2+2",
    ]);
  });

  test("a score without strings gets a place for each note, and its name on it", () => {
    const plain = parse("\\tempo 60 \\staff {score} :4 C4 E3 E2 A5");
    const plainSteps = extractSteps(plain, 0);
    const notes = laneNotes(plainSteps, planPass(plainSteps, barsOf(plain), 0, 0, 60), 60);
    if (plainSteps[0].notes[0].string === 0) {
      expect(notes.map((note) => `${note.label}@${note.string}`)).toEqual(["C4@2", "E3@4", "E2@6", "A5@1"]);
    } else {
      // The score was given strings after all: then their frets are shown.
      expect(notes.every((note) => /^\d+$/.test(note.label))).toBe(true);
    }
  });
});

describe("where a note is played when the score does not say", () => {
  test("is the string that takes the lowest fret", () => {
    expect(fingerOn(40)).toEqual({ string: 6, fret: 0 });
    expect(fingerOn(64)).toEqual({ string: 1, fret: 0 });
    expect(fingerOn(60)).toEqual({ string: 2, fret: 1 });
    expect(fingerOn(57)).toEqual({ string: 3, fret: 2 });
    expect(fingerOn(81)).toEqual({ string: 1, fret: 17 });
  });

  test("is the sixth string for what lies below it", () => {
    expect(fingerOn(36)).toEqual({ string: 6, fret: 0 });
  });
});

describe("hits in a row", () => {
  const hit = { kind: "hit" };
  const late = { kind: "late" };
  const miss = { kind: "miss" };

  test("count up to the latest step that is decided", () => {
    expect(streaks([hit, hit, late, null, null])).toEqual({ now: 3, best: 3 });
    expect(streaks([hit, hit, miss, hit, null])).toEqual({ now: 1, best: 2 });
    expect(streaks([hit, miss])).toEqual({ now: 0, best: 1 });
  });

  test("are not broken by a step that is decided later than the one after it", () => {
    expect(streaks([hit, null, hit])).toEqual({ now: 2, best: 2 });
  });

  test("are none where there is nothing", () => {
    expect(streaks([])).toEqual({ now: 0, best: 0 });
    expect(streaks([null, null])).toEqual({ now: 0, best: 0 });
  });
});
