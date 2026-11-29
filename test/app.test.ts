/** The parts of the app that do not touch the page: settings, history, plan. */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  bestChanges,
  bestSpeed,
  type ChangesRecord,
  changesPairs,
  changesRuns,
  changesSource,
  minutesOn,
  type PassRecord,
  type PracticeRecord,
  type SessionRecord,
  type StrumRecord,
  streak,
  bestStrum,
  lastStrumTempo,
  strumPatterns,
  strumSource,
  strumWentWell,
  type TuningRecord,
  type TimedRecord,
  weakBars,
  weekMinutes,
} from "../src/app/history";
import { type Language, resolveLocale, translate } from "../src/app/i18n";
import { BUILT_IN, builtIn, nameOf } from "../src/app/library";
import { en } from "../src/app/locales/en";
import { zhTW } from "../src/app/locales/zh-TW";
import { MAX_PACK_SIZE, PACK_FORMAT, packFileName, readPack, writePack } from "../src/app/pack";
import {
  completeUrl,
  findItem,
  MAX_ITEMS,
  MAX_LESSONS,
  MAX_REFERENCES,
  newGoal,
  newItem,
  coursesAgain,
  courseOf,
  MAX_ROUTINES,
  nextInCourse,
  partsOf,
  readRoutines,
  readUrl,
  relinkScores,
  type Routine,
  type Routines,
  tidyCourses,
  timedSource,
  withBrought,
  withoutCourse,
} from "../src/app/routine";
import { judgingFor } from "../src/app/settings";
import {
  CHANGE_PAIRS,
  FLUENT_CHANGES,
  goalStates,
  itemsFromPlan,
  planFromRoutine,
  planToday,
} from "../src/app/today";
import { CHORDS, findChord } from "../src/chords";
import { chordCheckId, EXERCISES, progressionId, readBars, readChordCheck } from "../src/exercises";
import { DEFAULT_VERIFIER_OPTIONS } from "../src/dsp/verifier";

/** Noon on a day of November 2026; the 28th is a Saturday. */
const noon = (day: number) => new Date(2026, 10, day, 12).getTime();

const pass = (speed: number, hits: number, steps = 16, bars: PassRecord["bars"] = []): PassRecord => ({
  speed,
  bpm: speed * 0.6,
  steps,
  hits,
  meanError: 30,
  bias: 10,
  bars,
  errors: [],
});

const session = (
  source: string,
  day: number,
  minutes: number,
  passes: PassRecord[] = [],
  wait: Partial<SessionRecord> = {},
): SessionRecord => ({
  source,
  name: source,
  mode: passes.length > 0 ? "tempo" : "wait",
  startedAt: noon(day),
  seconds: minutes * 60,
  passes,
  steps: 12,
  done: 12,
  retried: 0,
  ...wait,
});

/** A run of counting changes on a day, played to the end or not. */
const changes = (
  chords: [string, string],
  day: number,
  count: number,
  planned = 60,
  finished = true,
): ChangesRecord => ({
  source: changesSource(chords),
  name: chords.join(" - "),
  mode: "changes",
  startedAt: noon(day),
  seconds: finished ? planned + 3 : 20,
  chords,
  count,
  planned,
  finished,
  strict: false,
});

/** Time spent on a timed item on a day. */
const timed = (item: string, day: number, seconds: number, planned = 300): TimedRecord => ({
  source: timedSource(item),
  name: "Strumming",
  mode: "timed",
  startedAt: noon(day),
  seconds,
  planned,
  finished: seconds >= planned,
});

const strummed = (
  pattern: string,
  day: number,
  bpm: number,
  hits: number,
  strokes = 40,
  extras = 0,
  finished = true,
): StrumRecord => ({
  source: strumSource(pattern, 4),
  name: pattern,
  mode: "strum",
  startedAt: noon(day) + bpm,
  seconds: 30,
  pattern,
  beats: 4,
  bpm,
  strokes,
  hits,
  extras,
  bias: 20,
  finished,
});

const tuned = (day: number, strings: number): TuningRecord => ({
  source: "tuning",
  name: "",
  mode: "tuning",
  startedAt: noon(day),
  seconds: 60,
  cents: 5,
  tuned: strings,
  finished: strings === 6,
});

describe("judging", () => {
  test("the standard strictness is what the detector was tuned at", () => {
    expect(judgingFor("standard").options).toEqual(DEFAULT_VERIFIER_OPTIONS);
    expect(judgingFor("standard").tolerance).toBe(0.15);
  });

  test("strictness moves the tolerances the right way", () => {
    const loose = judgingFor("loose");
    const strict = judgingFor("strict");
    expect(loose.tolerance).toBeGreaterThan(strict.tolerance);
    expect(loose.options.toleranceCents).toBeGreaterThan(strict.options.toleranceCents);
    expect(loose.options.chordMinEvidence).toBeLessThan(strict.options.chordMinEvidence);
    // A wrong note in place of an octave double began to pass at 0.14.
    expect(loose.options.chordMaxForeign).toBeLessThan(0.14);
  });

  test("thresholds set by hand win over the strictness", () => {
    expect(judgingFor("strict", { toleranceCents: 80 }).options.toleranceCents).toBe(80);
  });

  test("for playing along, only strings that do not sound are let off on top of loose", () => {
    const game = judgingFor("game");
    const loose = judgingFor("loose");
    expect(game.options).toEqual({ ...loose.options, lenientChords: true });
    expect(game.tolerance).toBe(loose.tolerance);
    for (const strictness of ["loose", "standard", "strict"] as const) {
      expect(judgingFor(strictness).options.lenientChords).toBe(false);
    }
  });
});

describe("history", () => {
  const records = [
    session("open-strings", 23, 10),
    session("open-strings", 25, 18),
    session("c-major-scale", 26, 15, [pass(60, 16), pass(65, 13)]),
    session("c-major-scale", 27, 12, [pass(65, 15), pass(70, 16), pass(75, 10)]),
    session("open-strings", 27, 8),
    session("open-strings", 28, 5),
  ];

  test("minutes are summed per day", () => {
    expect(minutesOn(records, noon(27))).toBe(20);
    expect(minutesOn(records, noon(24))).toBe(0);
  });

  test("the week runs from Monday, and the streak back from today", () => {
    expect(weekMinutes(records, noon(28))).toEqual([10, 0, 18, 15, 20, 5, 0]);
    expect(streak(records, noon(28))).toBe(4);
    // Nothing yet on the 29th: the row still stands until that day is over.
    expect(streak(records, noon(29))).toBe(4);
    expect(streak(records, noon(30))).toBe(0);
  });

  test("the best speed is the fastest pass that hit nine in ten", () => {
    expect(bestSpeed(records, "c-major-scale")).toBe(70);
    expect(bestSpeed(records, "open-strings")).toBeNull();
  });

  test("a pass that left notes out is no speed reached", () => {
    const thinned = [
      ...records,
      session("c-major-scale", 28, 9, [{ ...pass(100, 16), detail: "beat" }, { ...pass(90, 16), detail: "half" }, pass(80, 16)]),
    ];
    expect(bestSpeed(thinned, "c-major-scale")).toBe(80);
  });

  test("weak bars are those that are often missed", () => {
    const withBars = [
      session("c-major-scale", 27, 5, [
        pass(70, 13, 16, [[1, 4, 4], [2, 4, 4], [3, 2, 4], [4, 3, 4]]),
        pass(70, 13, 16, [[1, 4, 4], [2, 4, 4], [3, 1, 4], [4, 4, 4]]),
      ]),
    ];
    expect(weakBars(withBars, noon(28))).toEqual([
      { source: "c-major-scale", name: "c-major-scale", bar: 3, hits: 3, steps: 8 },
    ]);
    // Too long ago to say anything about now.
    expect(weakBars(withBars, noon(28) + 20 * 86400000)).toEqual([]);
  });
});

describe("the plan for a day", () => {
  test("a beginner warms up and meets the first two exercises in wait mode", () => {
    const plan = planToday([], noon(28));
    expect(plan.map((item) => [item.source, item.mode])).toEqual([
      ["open-strings", "wait"],
      ["c-major-scale", "wait"],
      ["low-chromatic", "wait"],
      ["changes:A+D", "changes"],
    ]);
    expect(plan.every((item) => !item.done)).toBe(true);
  });

  test("an exercise that was met is taken up at its best speed", () => {
    const records = [
      session("c-major-scale", 26, 10, [pass(60, 16), pass(65, 15), pass(70, 12)]),
      session("low-chromatic", 26, 5),
    ];
    const plan = planToday(records, noon(28));
    expect(plan[1]).toMatchObject({ source: "c-major-scale", mode: "tempo", speed: 65, loop: true });
    expect(plan[2]).toMatchObject({ source: "low-chromatic", mode: "tempo", speed: 60 });
  });

  test("a mastered exercise makes way for the next", () => {
    const records = [session("c-major-scale", 26, 10, [pass(100, 16)])];
    expect(planToday(records, noon(28)).map((item) => item.source)).toEqual([
      "open-strings",
      "low-chromatic",
      "repeated-notes",
      "changes:A+D",
    ]);
  });

  test("what was practised today is ticked off, and the plan stays put", () => {
    const records = [
      session("c-major-scale", 26, 10, [pass(95, 16)]),
      session("open-strings", 28, 2),
      session("c-major-scale", 28, 6, [pass(95, 15), pass(100, 16)]),
    ];
    const plan = planToday(records, noon(28));
    expect(plan.slice(0, 3).map((item) => item.source)).toEqual([
      "open-strings",
      "c-major-scale",
      "low-chromatic",
    ]);
    expect(plan.map((item) => item.done)).toEqual([true, true, false, false]);
    expect(plan[0].result).toEqual({ key: "plan.done" });
    expect(plan[1].result).toEqual({ key: "plan.reached", params: { speed: 100 } });
  });

  test("changes are counted with the first pair that is not fluent yet", () => {
    const records = [
      changes(["A", "D"], 25, 28),
      changes(["D", "A"], 26, FLUENT_CHANGES),
      changes(["D", "E"], 27, 18),
    ];
    const item = planToday(records, noon(28)).at(-1);
    expect(item).toMatchObject({ source: "changes:D+E", mode: "changes", chords: ["D", "E"], seconds: 60 });
    expect(item?.detail).toEqual({ key: "plan.changesBeat", params: { seconds: 60, rate: 18 } });
  });

  test("with every pair fluent, the slowest one is taken up again", () => {
    const records = CHANGE_PAIRS.map((chords, i) =>
      changes(chords, 20, FLUENT_CHANGES + (i === 4 ? 1 : 10)),
    );
    expect(planToday(records, noon(28)).at(-1)?.chords).toEqual(CHANGE_PAIRS[4]);
  });

  test("a run today ticks the changes off with its rate", () => {
    const records = [changes(["A", "D"], 28, 12, 30), changes(["A", "D"], 28, 9, 60, false)];
    const item = planToday(records, noon(28)).at(-1);
    expect(item?.done).toBe(true);
    expect(item?.result).toEqual({ key: "plan.changes", params: { rate: 24 } });
  });

  test("the pairs of the plan are built-in chords", () => {
    for (const pair of CHANGE_PAIRS) {
      expect(pair.map((name) => findChord(name)?.name)).toEqual(pair);
    }
  });
});

describe("chord changes in the history", () => {
  const records = [
    changes(["A", "D"], 24, 20),
    changes(["D", "A"], 25, 31),
    changes(["A", "D"], 26, 40, 60, false),
    changes(["A", "D"], 27, 17, 30),
    changes(["G", "C"], 26, 12),
    session("open-strings", 27, 8),
  ];

  test("a pair is the same whichever chord was chosen first", () => {
    expect(changesSource(["D", "A"])).toBe(changesSource(["A", "D"]));
    expect(changesRuns(records, changesSource(["A", "D"])).map((run) => run.count)).toEqual([20, 31, 17]);
  });

  test("the best is in changes a minute, and only of runs played to the end", () => {
    // Seventeen in half a minute beats thirty-one in a whole one.
    expect(bestChanges(records, changesSource(["A", "D"]))).toBe(34);
    expect(bestChanges(records, changesSource(["E", "Am"]))).toBeNull();
  });

  test("pairs are listed with the latest first", () => {
    expect(changesPairs(records).map((run) => run.chords)).toEqual([
      ["A", "D"],
      ["G", "C"],
    ]);
  });

  test("runs count towards the minutes of a day like any practice", () => {
    expect(minutesOn(records, noon(27))).toBeCloseTo(8 + 33 / 60);
  });
});

describe("routines", () => {
  const stored = {
    active: "week-one",
    routines: [
      {
        id: "week-one",
        name: "  Week one  ",
        course: "First steps",
        goals: [
          { id: "goal-a-d", kind: "changes", chords: ["A", "D"], perMinute: 30 },
          { id: "goal-heart", kind: "check", label: "A and D by heart", met: true },
        ],
        references: [
          { label: "Lesson 3", url: "https://example.com/lessons/3", at: "" },
          { label: "The book, chapter 2", url: null, at: "p. 42" },
        ],
        items: [
          {
            id: "scale",
            kind: "piece",
            title: "",
            minutes: 6,
            note: "",
            references: [],
            piece: "c-major-scale",
            pieceName: "",
            mode: "tempo",
            speed: 70,
            loop: true,
            choose: false,
          },
          {
            id: "a-d",
            kind: "changes",
            title: "First two chords",
            minutes: 2,
            note: "Keep the first finger down.",
            references: [{ label: "Lesson", url: "https://example.com/lesson?part=2", at: "1:20" }],
            chords: ["A", "D"],
            seconds: 30,
            strict: true,
            choose: false,
          },
          { id: "strum", kind: "timed", title: "Strum along", minutes: 5, note: "", references: [], bpm: 90, beats: 4 },
        ],
      },
    ],
  };

  test("what was stored comes back as it was, tidied", () => {
    const read = readRoutines(stored);
    const { course: _title, ...withoutTitle } = stored.routines[0];
    expect(read).toEqual({
      active: "week-one",
      // The title it was stored with has become a course, which the routine is the part of.
      courses: [{ id: read.courses[0]?.id, name: "First steps", routines: ["week-one"] }],
      routines: [{ ...withoutTitle, name: "Week one" }],
    });
    expect(read.courses).toHaveLength(1);
    // Reading what was read changes nothing more.
    expect(readRoutines(JSON.parse(JSON.stringify(read)))).toEqual(read);
  });

  test("only links to the web are kept", () => {
    expect(readUrl("https://example.com/a b")).toBe("https://example.com/a%20b");
    expect(readUrl("http://example.com")).toBe("http://example.com/");
    for (const refused of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "file:///C:/Windows/win.ini",
      "blob:https://example.com/1",
      "tauri://localhost/",
      "/relative",
      "example.com",
      "",
    ]) {
      expect(readUrl(refused), refused).toBeNull();
    }
  });

  test("a reference needs an address or a label, and loses an address that is refused", () => {
    const references = [
      { label: "Pretends to be a lesson", url: "javascript:alert(1)" },
      { url: "https://example.com" },
      { label: "  Page 42 of the book  ", at: "  second line  " },
      { label: "", url: "" },
      { at: "1:20" },
      "https://example.com",
    ];
    const read = readRoutines({ routines: [{ references, items: [{ kind: "timed", references }] }] }).routines[0];
    const kept = [
      { label: "", url: "https://example.com/", at: "" },
      { label: "Page 42 of the book", url: null, at: "second line" },
    ];
    expect(read.references).toEqual(kept);
    expect(read.items[0].references).toEqual(kept);
  });

  test("an address typed without a scheme is taken for the web", () => {
    expect(completeUrl(" example.com/lesson ")).toBe("https://example.com/lesson");
    expect(completeUrl("http://example.com")).toBe("http://example.com");
    // A scheme that was typed is left for the check to refuse.
    expect(readUrl(completeUrl("javascript:alert(1)"))).toBeNull();
  });

  test("what is not understood is left out, and numbers are kept in range", () => {
    const read = readRoutines({
      active: "gone",
      routines: [
        "not a routine",
        {
          name: 7,
          items: [
            null,
            { kind: "video", title: "Not a kind of practice" },
            { kind: "piece" },
            { kind: "changes", chords: ["A", "A"] },
            { kind: "changes", chords: ["A", "H7"] },
            { kind: "changes", chords: ["E", "Am"], seconds: 5, minutes: 0 },
            { kind: "piece", piece: "legato", mode: "fast", speed: 5, minutes: 999, loop: "yes" },
            { kind: "timed", title: "x".repeat(500), bpm: 1000, minutes: "ten" },
            { kind: "timed", references: Array.from({ length: 20 }, (_, i) => ({ url: `https://example.com/${i}` })) },
          ],
        },
      ],
    });
    expect(read.active).toBeNull();
    expect(read.routines).toHaveLength(1);
    const [changesItem, pieceItem, long, linked] = read.routines[0].items;
    expect(read.routines[0].name).toBe("");
    expect(read.routines[0].items).toHaveLength(4);
    expect(changesItem).toMatchObject({ kind: "changes", chords: ["E", "Am"], seconds: 10, minutes: 1, strict: false });
    expect(pieceItem).toMatchObject({ kind: "piece", piece: "legato", pieceName: "", mode: "wait", speed: 20, minutes: 120, loop: false });
    expect(long).toMatchObject({ kind: "timed", bpm: 300, minutes: 5 });
    expect(long.title).toHaveLength(120);
    expect(linked.references).toHaveLength(MAX_REFERENCES);
    const lessons = Array.from({ length: 40 }, (_, i) => ({ label: `Lesson ${i}` }));
    expect(readRoutines({ routines: [{ references: lessons }] }).routines[0].references).toHaveLength(MAX_LESSONS);
    expect(readRoutines("nonsense")).toEqual({ routines: [], courses: [], active: null });
    expect(readRoutines(null)).toEqual({ routines: [], courses: [], active: null });
  });

  test("a routine holds no more items than it may", () => {
    const items = Array.from({ length: MAX_ITEMS + 5 }, () => ({ kind: "timed" }));
    expect(readRoutines({ routines: [{ items }] }).routines[0].items).toHaveLength(MAX_ITEMS);
  });

  test("ids differ throughout, so that an item is found by its id alone", () => {
    const read = readRoutines({
      routines: [
        { id: "same", items: [{ id: "same", kind: "timed" }, { id: "one", kind: "timed" }] },
        { id: "same", items: [{ id: "one", kind: "timed" }, { id: "no good!", kind: "timed" }] },
      ],
    });
    const ids = read.routines.flatMap((routine) => [routine.id, ...routine.items.map((item) => item.id)]);
    expect(new Set(ids).size).toBe(6);
    expect(ids[0]).toBe("same");
    expect(ids[2]).toBe("one");
    expect(findItem(read, "one")?.routine).toBe(read.routines[0]);
    expect(findItem(read, "nowhere")).toBeNull();
  });

  const routine: Routine = readRoutines(stored).routines[0];

  test("the plan of a routine is its items in their order", () => {
    const plan = planFromRoutine(routine, [changes(["D", "A"], 27, 22)], noon(28));
    expect(plan.map((item) => [item.source, item.mode, item.minutes, item.done])).toEqual([
      ["c-major-scale", "tempo", 6, false],
      [changesSource(["A", "D"]), "changes", 2, false],
      [timedSource("strum"), "timed", 5, false],
    ]);
    expect(plan.map((item) => item.detail)).toEqual([
      { key: "plan.tempoFrom", params: { speed: 70 } },
      { key: "plan.changesBeat", params: { seconds: 30, rate: 22 } },
      { key: "plan.timedClick", params: { bpm: 90 } },
    ]);
    expect(plan[1]).toMatchObject({ title: "First two chords", strict: true, seconds: 30, chords: ["A", "D"] });
    expect(plan[1].references).toEqual(stored.routines[0].items[1].references);
    expect(plan[2].item).toBe("strum");
  });

  test("what was practised today is ticked off, each kind in its own way", () => {
    const records = [
      session("c-major-scale", 28, 6, [pass(70, 16), pass(75, 15)]),
      changes(["A", "D"], 28, 14, 30),
      timed("strum", 28, 100),
      timed("other", 28, 300),
    ];
    const plan = planFromRoutine(routine, records, noon(28));
    expect(plan.map((item) => item.result)).toEqual([
      { key: "plan.reached", params: { speed: 75 } },
      { key: "plan.changes", params: { rate: 28 } },
      { key: "plan.timedPart", params: { minutes: 2 } },
    ]);
    const through = planFromRoutine(routine, [...records, timed("strum", 28, 300)], noon(28));
    expect(through[2].result).toEqual({ key: "plan.done" });
    // Yesterday's practice does not tick off today's.
    expect(planFromRoutine(routine, records, noon(29)).every((item) => !item.done)).toBe(true);
  });

  test("timed practice counts towards the day and leaves the judged figures alone", () => {
    const records = [timed("strum", 27, 300), timed("strum", 28, 90), session("open-strings", 28, 5)];
    expect(minutesOn(records, noon(28))).toBeCloseTo(6.5);
    expect(streak(records, noon(28))).toBe(2);
    expect(bestSpeed(records, timedSource("strum"))).toBeNull();
    expect(weakBars(records, noon(28))).toEqual([]);
  });

  test("the plan the app makes can be taken over as a routine", () => {
    const made = planToday([], noon(28));
    const items = itemsFromPlan(made);
    expect(items.map((item) => item.kind)).toEqual(["piece", "piece", "piece", "changes"]);
    const copy: Routine = { id: "copy", name: "", references: [], goals: [], items };
    expect(readRoutines({ routines: [copy] }).routines[0]).toEqual(copy);
    const plan = planFromRoutine(copy, [], noon(28));
    expect(plan.map((item) => [item.source, item.mode, item.minutes])).toEqual(
      made.map((item) => [item.source, item.mode, item.minutes]),
    );
  });

  test("goals are read like items: known kinds, known chords, numbers in range", () => {
    const goals = [
      { kind: "changes", chords: ["E", "Am"], perMinute: 100000 },
      { kind: "changes", chords: ["E", "E"], perMinute: 30 },
      { kind: "changes", chords: ["E", "H7"] },
      { kind: "check", label: "   " },
      { kind: "check", label: "  Tuned by ear  ", met: "yes" },
      { kind: "speed", piece: "legato", speed: 1000 },
      { kind: "speed", pieceName: "a-riff.gp" },
      { kind: "speed", speed: 80 },
      { kind: "tuning", string: 6 },
      "a goal",
    ];
    expect(readRoutines({ routines: [{ goals }] }).routines[0].goals).toMatchObject([
      { kind: "changes", chords: ["E", "Am"], perMinute: 200 },
      { kind: "check", label: "Tuned by ear", met: false },
      { kind: "speed", piece: "legato", pieceName: "", speed: 200 },
      // A score that is known by its name alone, at the speed it is written in.
      { kind: "speed", piece: "", pieceName: "a-riff.gp", speed: 100 },
    ]);
  });

  test("a goal for a speed is reached by a pass at that speed that went well", () => {
    expect(newGoal("speed", "c-major-scale")).toMatchObject({ kind: "speed", piece: "c-major-scale", speed: 100 });
    const reaching: Routine = {
      id: "r",
      name: "",
      references: [],
      goals: [{ id: "g", kind: "speed", piece: "c-major-scale", pieceName: "", speed: 120 }],
      items: [],
    };
    const state = (records: SessionRecord[]) => goalStates(reaching, records).map(({ met, best }) => [met, best]);
    expect(state([])).toEqual([[false, null]]);
    // Fifteen of sixteen is a pass that went well; twelve is not.
    expect(state([session("c-major-scale", 26, 5, [pass(100, 15), pass(120, 12)])])).toEqual([[false, 100]]);
    expect(state([session("c-major-scale", 26, 5, [pass(100, 15)]), session("c-major-scale", 27, 5, [pass(125, 16)])])).toEqual([
      [true, 125],
    ]);
    // Another piece says nothing about this one.
    expect(state([session("legato", 27, 5, [pass(150, 16)])])).toEqual([[false, null]]);
  });

  test("a goal finds its score by name, as an item does", () => {
    const waiting: Routine = {
      id: "r",
      name: "",
      references: [],
      goals: [{ id: "g", kind: "speed", piece: "", pieceName: "a-riff.gp", speed: 90 }, newGoal("check", "By heart")],
      items: [],
    };
    const all = { routines: [waiting], courses: [], active: null };
    expect(relinkScores(all, [{ id: "file:other", name: "another.gp" }])).toBe(all);
    const linked = relinkScores(all, [{ id: "file:riff", name: "a-riff.gp" }]);
    expect(linked.routines[0].goals[0]).toMatchObject({ piece: "file:riff", pieceName: "a-riff.gp", speed: 90 });
    expect(linked.routines[0].goals[1]).toBe(waiting.goals[1]);
  });

  test("a chord can be checked in any fingering of it", () => {
    // G without its fifth string, which one way of playing it leaves out.
    const id = chordCheckId("G", [3, null, 0, 0, 0, 3]);
    expect(id).toBe("chord-check:G:3x0003");
    expect(readChordCheck(id)).toMatchObject({ chord: { name: "G" }, frets: [3, null, 0, 0, 0, 3], usual: false });
    // A without its first string, which is no fingering the table lists.
    expect(readChordCheck("chord-check:A:x0222x")).toMatchObject({ frets: [null, 0, 2, 2, 2, null], usual: false });
    expect(readChordCheck("chord-check:G:320003")).toMatchObject({ usual: true });
    // Not a fingering of the chord: a note that is not in it, one string, something else.
    for (const wrong of ["chord-check:G:3x0000", "chord-check:G:3xxxxx", "chord-check:G:3x003", "chord-check:G:3x0003:x", "chord-check:G:"]) {
      expect(readChordCheck(wrong), wrong).toBeUndefined();
    }
    // It is a piece without being listed, named with its fingering.
    expect(builtIn(id)).toEqual({ id, name: "", kind: "chord" });
    expect(BUILT_IN.some((piece) => piece.id === id)).toBe(false);
    expect(builtIn("chord-check:G:3x0000")).toBeUndefined();
    expect(nameOf(id, "")).toContain("3x0003");
    expect(nameOf("chord-check:G", "")).not.toContain("320003");
  });

  test("the metronome of a timed item has a metre, four to a bar unless it says otherwise", () => {
    const items = [
      { kind: "timed", bpm: 120, beats: 6 },
      { kind: "timed", bpm: 90 },
      { kind: "timed", bpm: 90, beats: 100 },
      { kind: "timed", bpm: 90, beats: "six" },
      { kind: "timed", beats: 3 },
    ];
    const read = readRoutines({ routines: [{ items }] }).routines[0];
    expect(read.items).toMatchObject([
      { bpm: 120, beats: 6 },
      { bpm: 90, beats: 4 },
      { bpm: 90, beats: 12 },
      { bpm: 90, beats: 4 },
      { bpm: null, beats: 3 },
    ]);
    expect(planFromRoutine(read, [], noon(28)).map((entry) => entry.detail)).toEqual([
      { key: "plan.timedClickIn", params: { bpm: 120, beats: 6 } },
      { key: "plan.timedClick", params: { bpm: 90 } },
      { key: "plan.timedClickIn", params: { bpm: 90, beats: 12 } },
      { key: "plan.timedClick", params: { bpm: 90 } },
      { key: "plan.timed" },
    ]);
  });

  test("a chord progression is a piece without being listed, named by its bars", () => {
    const blues = readBars("G7*4,C7*2,G7*2,D7,C7,G7,D7");
    const id = blues === undefined ? "" : progressionId(blues);
    expect(builtIn(id)).toEqual({ id, name: "", kind: "chord" });
    expect(BUILT_IN.some((piece) => piece.id === id)).toBe(false);
    expect(builtIn("chord-progression:G,H7")).toBeUndefined();
    expect(nameOf(id, "")).toContain("G7 ×4 C7 ×2 G7 ×2 D7 C7 G7 D7");
    // A long one is named by how it begins.
    const long = readBars(Array.from({ length: 30 }, (_, i) => (i % 2 ? "Em" : "A7sus4")).join(","));
    const name = nameOf(long === undefined ? "" : progressionId(long), "");
    expect(name.endsWith("…")).toBe(true);
    expect(name.length).toBeLessThan(70);
    // An item and a goal for one are kept like any other piece.
    const read = readRoutines({
      routines: [{ items: [{ kind: "piece", piece: id, mode: "tempo" }], goals: [{ kind: "speed", piece: id, speed: 150 }] }],
    }).routines[0];
    expect(read.items[0]).toMatchObject({ kind: "piece", piece: id, mode: "tempo", choose: false });
    expect(read.goals[0]).toMatchObject({ kind: "speed", piece: id, speed: 150 });
  });

  test("a run of strumming went well with nine strokes in ten on time and few too many", () => {
    expect(strumWentWell(strummed("D-DU-UDU", 26, 80, 36))).toBe(true);
    expect(strumWentWell(strummed("D-DU-UDU", 26, 80, 35))).toBe(false);
    // Strumming on every place hits every stroke, and is no pattern.
    expect(strumWentWell(strummed("D-DU-UDU", 26, 80, 40, 40, 5))).toBe(false);
    expect(strumWentWell(strummed("D-DU-UDU", 26, 80, 40, 40, 4))).toBe(true);
    expect(strumWentWell(strummed("D-DU-UDU", 26, 80, 40, 40, 0, false))).toBe(false);
    const records = [
      strummed("D-DU-UDU", 25, 60, 40),
      strummed("D-DU-UDU", 26, 90, 38),
      strummed("D-DU-UDU", 27, 110, 30),
      strummed("D-D-D-D-", 27, 140, 40),
    ];
    // The fastest run that went well, of that pattern.
    expect(bestStrum(records, strumSource("D-DU-UDU", 4))).toBe(90);
    expect(bestStrum(records, strumSource("DUDUDUDU", 4))).toBeNull();
    expect(strumPatterns(records).map((record) => [record.pattern, record.bpm])).toEqual([
      ["D-D-D-D-", 140],
      ["D-DU-UDU", 110],
    ]);
  });

  test("strumming and tuning are items like the others, read with care", () => {
    const items = [
      { kind: "strum", pattern: "d-du-udu", bpm: 1000, bars: 0 },
      { kind: "strum", pattern: "D--DUD", beats: 6, bpm: 150, bars: 12 },
      // Seven places do not share four beats, and a bar without a strum is none.
      { kind: "strum", pattern: "D-DU-UD" },
      { kind: "strum", pattern: "--------" },
      { kind: "strum" },
      { kind: "tuning" },
      { kind: "tuning", cents: 100, minutes: 3 },
    ];
    const goals = [
      { kind: "strum", pattern: "D-DU-UDU", bpm: 80 },
      { kind: "strum", pattern: "DUD", beats: 4, bpm: 80 },
    ];
    const read = readRoutines({ routines: [{ items, goals }] }).routines[0];
    expect(read.items).toMatchObject([
      { kind: "strum", pattern: "D-DU-UDU", beats: 4, bpm: 200, bars: 1, minutes: 3 },
      { kind: "strum", pattern: "D--DUD", beats: 6, bpm: 150, bars: 12 },
      { kind: "tuning", cents: 5, minutes: 2 },
      { kind: "tuning", cents: 25, minutes: 3 },
    ]);
    expect(read.goals).toMatchObject([{ kind: "strum", pattern: "D-DU-UDU", beats: 4, bpm: 80 }]);
    for (const kind of ["strum", "tuning"] as const) {
      const made = newItem(kind, "");
      expect(readRoutines({ routines: [{ items: [made] }] }).routines[0].items[0]).toEqual(made);
    }
    const goal = newGoal("strum");
    expect(readRoutines({ routines: [{ goals: [goal] }] }).routines[0].goals[0]).toEqual(goal);
  });

  test("strumming and tuning are planned, practised and reached like the others", () => {
    const read = readRoutines({
      routines: [
        {
          items: [{ kind: "tuning" }, { kind: "strum", pattern: "D-DU-UDU", bpm: 80, bars: 8 }],
          goals: [{ kind: "strum", pattern: "D-DU-UDU", bpm: 100 }],
        },
      ],
    }).routines[0];
    const plan = (records: PracticeRecord[]) =>
      planFromRoutine(read, records, noon(28)).map((entry) => [entry.mode, entry.done, entry.result?.key ?? null]);
    expect(planFromRoutine(read, [], noon(28)).map((entry) => entry.detail)).toEqual([
      { key: "plan.tuning", params: { cents: 5 } },
      { key: "plan.strumAt", params: { bpm: 80, bars: 8 } },
    ]);
    expect(plan([])).toEqual([
      ["tuning", false, null],
      ["strum", false, null],
    ]);
    // Four strings in tune are a beginning; the pattern at any tempo is the item practised.
    expect(plan([tuned(28, 4), strummed("D-DU-UDU", 28, 60, 30)])).toEqual([
      ["tuning", true, "plan.tunedPart"],
      ["strum", true, "plan.strum"],
    ]);
    expect(plan([tuned(28, 4), tuned(28, 6)])[0]).toEqual(["tuning", true, "plan.tuned"]);
    // Of two runs today, the one that went better is told.
    expect(planFromRoutine(read, [strummed("D-DU-UDU", 28, 60, 30), strummed("D-DU-UDU", 28, 70, 38)], noon(28))[1].result).toEqual({
      key: "plan.strum",
      params: { hits: 38, strokes: 40 },
    });
    expect(plan([strummed("DUDUDUDU", 28, 60, 40), tuned(27, 6)])).toEqual([
      ["tuning", false, null],
      ["strum", false, null],
    ]);
    const goal = (records: PracticeRecord[]) => goalStates(read, records).map(({ met, best }) => [met, best]);
    expect(goal([])).toEqual([[false, null]]);
    expect(goal([strummed("D-DU-UDU", 26, 90, 40)])).toEqual([[false, 90]]);
    expect(goal([strummed("D-DU-UDU", 26, 90, 40), strummed("D-DU-UDU", 27, 105, 37)])).toEqual([[true, 105]]);
  });

  test("the tempo of a strumming item can be left to the player", () => {
    const read = readRoutines({
      routines: [
        {
          items: [
            { kind: "strum", pattern: "D-DU-UDU", bpm: null, bars: 4 },
            // A tempo that is left out is the first one, as it was before.
            { kind: "strum", pattern: "DUDUDUDU" },
          ],
        },
      ],
    }).routines[0];
    expect(read.items).toMatchObject([
      { kind: "strum", pattern: "D-DU-UDU", bpm: null, bars: 4 },
      { kind: "strum", pattern: "DUDUDUDU", bpm: 80 },
    ]);
    // It goes into a file and comes back as it is.
    expect(readPack(writePack([read]))).toMatchObject({ routines: [{ items: [{ bpm: null }, { bpm: 80 }] }] });
    const planned = (records: PracticeRecord[]) => {
      const [own, set] = planFromRoutine(read, records, noon(28));
      return [own.detail, own.bpm, set.bpm];
    };
    // Never strummed, no tempo is asked for: the strumming screen keeps its own.
    expect(planned([])).toEqual([{ key: "plan.strumOwn", params: { bars: 4 } }, undefined, 80]);
    // Then it begins where the pattern was strummed last, today as well and
    // whether or not that run went to the end. Another pattern says nothing.
    const records = [
      strummed("D-DU-UDU", 26, 90, 40),
      strummed("D-DU-UDU", 27, 60, 12, 40, 0, false),
      strummed("DUDUDUDU", 27, 120, 40),
    ];
    expect(planned(records).slice(1)).toEqual([60, 80]);
    expect(planned([...records, strummed("D-DU-UDU", 28, 75, 38)]).slice(1)).toEqual([75, 80]);
    expect(lastStrumTempo(records, strumSource("D-DU-UDU", 4))).toBe(60);
    expect(lastStrumTempo(records, strumSource("D-D-D-D-", 4))).toBeNull();
    // At any tempo the pattern is the item practised.
    expect(planFromRoutine(read, [strummed("D-DU-UDU", 28, 75, 38)], noon(28)).map((entry) => entry.done)).toEqual([true, false]);
  });

  test("the chords of an item can be left to the player", () => {
    const items = [
      { kind: "changes", chords: ["A", "Dm"], choose: true },
      { kind: "changes", chords: ["A", "Dm"], choose: "yes" },
      { kind: "piece", piece: "chord-check:Dm", choose: true },
      // Only the chord of a check can be chosen, not any piece.
      { kind: "piece", piece: "c-major-scale", choose: true },
    ];
    const read = readRoutines({ routines: [{ items }] }).routines[0];
    expect(read.items.map((item) => "choose" in item && item.choose)).toEqual([true, false, true, false]);

    const plan = (records: PracticeRecord[]) => planFromRoutine(read, records, noon(28)).map((entry) => entry.done);
    expect(plan([])).toEqual([false, false, false, false]);
    // Changes between any two chords are the first item practised, not the second.
    expect(plan([changes(["G", "C"], 28, 30)])).toEqual([true, false, false, false]);
    expect(planFromRoutine(read, [changes(["G", "C"], 28, 30), changes(["E", "Am"], 28, 44)], noon(28))[0].result).toEqual({
      key: "plan.changes",
      params: { rate: 44 },
    });
    // The check of any chord is the third, and no other piece is.
    expect(plan([session("chord-check:G:3x0003", 28, 2)])).toEqual([false, false, true, false]);
    expect(plan([session("legato", 28, 2)])).toEqual([false, false, false, false]);
    // Yesterday's practice is not today's.
    expect(plan([changes(["G", "C"], 27, 30), session("chord-check:Dm", 27, 2)])).toEqual([false, false, false, false]);
  });

  test("the check of a chord is a piece, named after the chord", () => {
    expect(chordCheckId("Cadd9")).toBe("chord-check:Cadd9");
    expect(readChordCheck("chord-check:D/F#")).toMatchObject({ chord: { name: "D/F#" }, usual: true });
    expect(readChordCheck("chord-check:H7")).toBeUndefined();
    expect(readChordCheck("c-major-scale")).toBeUndefined();
    expect(BUILT_IN.map((piece) => piece.id)).toEqual([
      ...EXERCISES.map((exercise) => exercise.id),
      ...CHORDS.map((chord) => `chord-check:${chord.name}`),
    ]);
    // An item for one is kept like any other piece.
    const items = [{ kind: "piece", piece: "chord-check:Cadd9", minutes: 2 }];
    expect(readRoutines({ routines: [{ items }] }).routines[0].items[0]).toMatchObject({
      kind: "piece",
      piece: "chord-check:Cadd9",
      mode: "wait",
    });
  });

  test("a goal for changes is reached by the best run, one to tick off by the player", () => {
    const states = (records: ChangesRecord[]) => goalStates(routine, records).map(({ met, best }) => [met, best]);
    expect(states([])).toEqual([[false, null], [true, null]]);
    expect(states([changes(["D", "A"], 26, 24)])).toEqual([[false, 24], [true, null]]);
    // A run that was stopped says nothing; one in half a minute counts double.
    expect(states([changes(["A", "D"], 26, 50, 60, false), changes(["A", "D"], 27, 15, 30)])).toEqual([
      [true, 30],
      [true, null],
    ]);
  });

  const named = (id: string, goals: Routine["goals"] = []): Routine => ({ id, name: id, references: [], goals, items: [] });

  test("the parts of a course follow each other in its order, and other routines stand alone", () => {
    const all: Routines = {
      active: null,
      routines: ["a1", "alone", "b1", "a2", "also", "a3"].map((id) => named(id)),
      // The order is the course's own, whatever order the routines are kept in.
      courses: [
        { id: "a", name: "A", routines: ["a1", "a3", "a2"] },
        { id: "b", name: "B", routines: ["b1"] },
      ],
    };
    expect(nextInCourse(all, "a1")?.id).toBe("a3");
    expect(nextInCourse(all, "a3")?.id).toBe("a2");
    expect(nextInCourse(all, "a2")).toBeNull();
    expect(nextInCourse(all, "b1")).toBeNull();
    expect(nextInCourse(all, "alone")).toBeNull();
    expect(nextInCourse(all, "nowhere")).toBeNull();
    expect(courseOf(all, "a2")?.name).toBe("A");
    expect(courseOf(all, "also")).toBeNull();
    expect(partsOf(all, all.courses[0]).map((part) => part.id)).toEqual(["a1", "a3", "a2"]);
  });

  test("courses are read as they are kept: by the ids of their parts", () => {
    const stored = {
      routines: [{ id: "one" }, { id: "two" }, { id: "three" }, { id: "four" }],
      courses: [
        { id: "first", name: "  First  ", routines: ["two", "one", "gone", "two", 7] },
        // A routine is a part of one course: the second to name it does not get it.
        { id: "second", name: "Second", routines: ["one", "three"] },
        "a course",
      ],
    };
    const read = readRoutines(stored);
    expect(read.courses).toEqual([
      { id: "first", name: "First", routines: ["two", "one"] },
      { id: "second", name: "Second", routines: ["three"] },
    ]);
    expect(readRoutines(JSON.parse(JSON.stringify(read)))).toEqual(read);
  });

  test("routines that name the title of a course, as files and older versions have it, make that course", () => {
    const read = readRoutines({
      course: " First steps ",
      routines: [{ name: "One" }, { name: "Two", course: "Another" }, { name: "Three" }, { name: "Four", course: "Another" }],
    });
    const names = (ids: string[]) => ids.map((id) => read.routines.find((routine) => routine.id === id)?.name);
    expect(read.courses.map((course) => [course.name, names(course.routines)])).toEqual([
      ["First steps", ["One", "Three"]],
      ["Another", ["Two", "Four"]],
    ]);
    expect(read.routines.every((routine) => !("course" in routine))).toBe(true);
    // Without a title, there is no course.
    expect(readRoutines({ routines: [{ name: "Alone" }] }).courses).toEqual([]);
  });

  test("courses are put right when a routine goes", () => {
    const all: Routines = {
      active: null,
      routines: [named("one"), named("three")],
      courses: [{ id: "c", name: "C", routines: ["one", "two", "three"] }],
    };
    expect(tidyCourses(all).courses[0].routines).toEqual(["one", "three"]);
    const tidy: Routines = { ...all, courses: [{ id: "c", name: "C", routines: ["one", "three"] }] };
    expect(tidyCourses(tidy)).toBe(tidy);
  });

  test("a course goes with the routines that are its parts", () => {
    const all: Routines = {
      active: "a2",
      routines: [named("a1"), named("alone"), named("a2")],
      courses: [{ id: "a", name: "A", routines: ["a1", "a2"] }],
    };
    expect(withoutCourse(all, "a")).toEqual({ active: null, routines: [named("alone")], courses: [] });
    expect(withoutCourse({ ...all, active: "alone" }, "a").active).toBe("alone");
    expect(withoutCourse(all, "nowhere")).toBe(all);
  });

  test("what a file brings is added, or brings a course of the same name up to date", () => {
    const tick = (label: string, met: boolean) => ({ id: `${label}-${met}`, kind: "check" as const, label, met });
    const all: Routines = {
      active: "old2",
      routines: [named("old1", [tick("A by heart", true), tick("Tuned by ear", false)]), named("mine"), named("old2", [tick("Gone", true)])],
      courses: [{ id: "old", name: "First steps", routines: ["old1", "old2"] }],
    };
    const brought = {
      routines: [named("new1", [tick("A by heart", false), tick("New goal", false)]), named("new2"), named("new3"), named("loose")],
      courses: [{ id: "new", name: "First steps", routines: ["new1", "new2", "new3"] }],
    };
    expect(coursesAgain(all, brought).map((course) => course.id)).toEqual(["old"]);

    // Added: both courses are there, and the day is planned from the first of what came.
    const both = withBrought(all, brought, false);
    expect(both?.courses.map((course) => course.id)).toEqual(["old", "new"]);
    expect(both?.routines.map((routine) => routine.id)).toEqual(["old1", "mine", "old2", "new1", "new2", "new3", "loose"]);
    expect(both?.active).toBe("new1");

    // Brought up to date: the old parts go, the new ones come, the rest stays.
    const updated = withBrought(all, brought, true);
    expect(updated?.courses).toEqual([{ id: "new", name: "First steps", routines: ["new1", "new2", "new3"] }]);
    expect(updated?.routines.map((routine) => routine.id)).toEqual(["mine", "new1", "new2", "new3", "loose"]);
    // What was ticked off in the part at the same place stays ticked off.
    expect(updated?.routines[1].goals.map((goal) => goal.kind === "check" && goal.met)).toEqual([true, false]);
    // The day was planned from the second part, and is again.
    expect(updated?.active).toBe("new2");
    // A day planned from something else stays as it was planned.
    expect(withBrought({ ...all, active: "mine" }, brought, true)?.active).toBe("mine");
    // A course that became shorter: the last part takes the place of those that went.
    const shorter = { routines: [named("only")], courses: [{ id: "short", name: "First steps", routines: ["only"] }] };
    expect(withBrought(all, shorter, true)?.active).toBe("only");
    // Nothing of the name is there: updating adds.
    const other = { routines: [named("x")], courses: [{ id: "x", name: "Other", routines: ["x"] }] };
    expect(coursesAgain(all, other)).toEqual([]);
    expect(withBrought(all, other, true)?.courses.map((course) => course.name)).toEqual(["First steps", "Other"]);
  });

  test("what does not fit is not taken in", () => {
    const all: Routines = { active: null, routines: Array.from({ length: MAX_ROUTINES }, (_, i) => named(`r${i}`)), courses: [] };
    expect(withBrought(all, { routines: [named("more")], courses: [] }, false)).toBeNull();
  });

  test("a new item of each kind is one that reading keeps", () => {
    const items = (["piece", "changes", "timed"] as const).map((kind) => newItem(kind, "open-strings"));
    const goals = [newGoal("changes"), newGoal("check", "Played a song to someone")];
    expect(readRoutines({ routines: [{ id: "r", items, goals }] }).routines[0]).toEqual({
      id: "r",
      name: "",
      references: [],
      goals,
      items,
    });
  });
});

describe("routines as files", () => {
  const song: Routine = {
    id: "week-two",
    name: "Week two",
    goals: [
      { id: "goal-e-a", kind: "changes", chords: ["E", "A"], perMinute: 30 },
      { id: "goal-song", kind: "check", label: "Played the song without the backing track", met: true },
    ],
    references: [{ label: "Lesson 4", url: "https://example.com/lessons/4", at: "" }],
    items: [
      {
        id: "song",
        kind: "piece",
        title: "",
        minutes: 10,
        note: "Without the backing track once.",
        references: [],
        piece: "file:here",
        pieceName: "two-chords.gp",
        mode: "wait",
        speed: 100,
        loop: false,
        choose: false,
      },
      { id: "strum", kind: "timed", title: "Strum along", minutes: 5, note: "", references: [], bpm: null, beats: 4 },
    ],
  };

  /**
   * A routine as a file carries it: without the ids, which reading makes
   * anew, and with nothing ticked off.
   */
  const content = (routine: Routine) => ({
    ...routine,
    id: "",
    goals: routine.goals.map((goal) => ({ ...goal, id: "", ...(goal.kind === "check" ? { met: false } : {}) })),
    items: routine.items.map((item) => ({ ...item, id: "" })),
  });

  test("a routine written to a file is read back the same, under new ids", () => {
    const read = readPack(writePack([song]));
    if ("error" in read) {
      throw new Error(read.error);
    }
    expect(read.routines.map(content)).toEqual([content(song)]);
    const [routine] = read.routines;
    const ids = [routine.id, ...routine.items.map((item) => item.id), ...routine.goals.map((goal) => goal.id)];
    expect(new Set([...ids, "week-two", "song", "strum", "goal-e-a", "goal-song"]).size).toBe(10);
    // Read twice, it is there twice, and neither copy takes the other's records.
    const again = readPack(writePack([song]));
    expect("error" in again ? [] : again.routines[0].items.map((item) => item.id)).not.toEqual(ids.slice(1, 3));
  });

  test("a course written to a file is read back as a course, its parts in their order", () => {
    const parts = [song, { ...song, id: "week-three", name: "Week three", goals: [], items: [] }];
    const text = writePack(parts, "First steps");
    // The file names the course once, for all its routines.
    expect(JSON.parse(text)).toMatchObject({ course: "First steps", routines: [{ name: "Week two" }, { name: "Week three" }] });
    expect(JSON.parse(text).routines.some((routine: object) => "course" in routine)).toBe(false);
    const read = readPack(text);
    if ("error" in read) {
      throw new Error(read.error);
    }
    expect(read.courses).toEqual([{ id: read.courses[0].id, name: "First steps", routines: read.routines.map((routine) => routine.id) }]);
    expect(read.routines.map((routine) => routine.name)).toEqual(["Week two", "Week three"]);
    // Routines written on their own are parts of no course.
    const alone = readPack(writePack([song]));
    expect("error" in alone ? null : alone.courses).toEqual([]);
  });

  test("a file is a plan to follow: what was ticked off stays with the player", () => {
    expect(JSON.parse(writePack([song])).routines[0].goals[1].met).toBe(false);
    const ticked = JSON.stringify({ format: PACK_FORMAT, routines: [song] });
    const read = readPack(ticked);
    expect("error" in read ? null : read.routines[0].goals[1]).toMatchObject({ kind: "check", met: false });
  });

  test("files of the earlier formats are still read", () => {
    const read = readPack(JSON.stringify({ format: "guitauri-routines/1", routines: [{ name: "Old", items: [{ kind: "timed" }] }] }));
    expect("error" in read ? null : read.routines[0]).toMatchObject({ name: "Old", goals: [] });
    for (const format of [2, 3, 4, 5, 6, 7].map((number) => `guitauri-routines/${number}`)) {
      const earlier = readPack(JSON.stringify({ format, routines: [song] }));
      expect("error" in earlier ? null : earlier.routines[0]).toMatchObject({ name: "Week two" });
    }
  });

  test("the chords and exercises that the README names for files are those of the app", () => {
    const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
    const listed = (from: string, to: string) => readme.slice(readme.indexOf(from), readme.indexOf(to));
    const chords = listed("*   Open: A, D, E", "The built-in exercises are those")
      .split("\n")
      .flatMap((line) => line.replace(/^.*: /, "").replace(/\.$/, "").split(", "))
      .filter((name) => name !== "");
    expect(chords).toEqual(CHORDS.map((chord) => chord.name));
    const exercises = [...listed("The built-in exercises are those", "To check a file").matchAll(/`([a-z-]+)`/g)];
    expect(exercises.map((match) => match[1])).toEqual(EXERCISES.map((exercise) => exercise.id));
  });

  test("a file says what it is, and anything else is turned away", () => {
    expect(JSON.parse(writePack([song])).format).toBe(PACK_FORMAT);
    expect(readPack("not json")).toEqual({ error: "notJson" });
    expect(readPack("[]")).toEqual({ error: "notPack" });
    expect(readPack("null")).toEqual({ error: "notPack" });
    expect(readPack(JSON.stringify({ routines: [song] }))).toEqual({ error: "notPack" });
    expect(readPack(JSON.stringify({ format: "someone-else/1", routines: [song] }))).toEqual({ error: "notPack" });
    expect(readPack(JSON.stringify({ format: "guitauri-routines/9", routines: [song] }))).toEqual({ error: "newer" });
    expect(readPack(JSON.stringify({ format: PACK_FORMAT, routines: [] }))).toEqual({ error: "empty" });
    expect(readPack(JSON.stringify({ format: PACK_FORMAT }))).toEqual({ error: "empty" });
    expect(readPack(" ".repeat(MAX_PACK_SIZE + 1))).toEqual({ error: "tooLarge" });
  });

  test("a file brings in nothing but what a routine is made of", () => {
    const text = JSON.stringify({
      format: PACK_FORMAT,
      active: "evil",
      routines: [
        {
          id: "evil",
          name: "<img src=x onerror=alert(1)>",
          onload: "alert(1)",
          references: [{ label: "Click me", url: "javascript:alert(1)" }],
          items: [
            { kind: "timed", title: "<script>alert(1)</script>", html: "<b>x</b>", minutes: 1e9, bpm: -5 },
            { kind: "run", command: "rm -rf" },
          ],
        },
      ],
    });
    const read = readPack(text);
    if ("error" in read) {
      throw new Error(read.error);
    }
    const [routine] = read.routines;
    expect(Object.keys(routine).sort()).toEqual(["goals", "id", "items", "name", "references"]);
    expect(routine.references).toEqual([]);
    expect(routine.items).toHaveLength(1);
    expect(Object.keys(routine.items[0]).sort()).toEqual(["beats", "bpm", "id", "kind", "minutes", "note", "references", "title"]);
    expect(routine.items[0]).toMatchObject({ minutes: 120, bpm: 30 });
    // Markup is kept as the text it is; the screens show text as text.
    expect(routine.name).toBe("<img src=x onerror=alert(1)>");
    expect(routine.id).not.toBe("evil");
  });

  test("an item finds its score by name once the score is in the library", () => {
    const all = { routines: [song], courses: [], active: null };
    expect(relinkScores(all, [])).toBe(all);
    expect(relinkScores(all, [{ id: "file:other", name: "another.gp" }])).toBe(all);
    const linked = relinkScores(all, [
      { id: "file:other", name: "another.gp" },
      { id: "file:there", name: "two-chords.gp" },
    ]);
    expect(linked.routines[0].items[0]).toMatchObject({ piece: "file:there", pieceName: "two-chords.gp" });
    expect(linked.routines[0].items[1]).toBe(song.items[1]);
    // What is found stays where it points, even with a namesake about.
    const scores = [
      { id: "file:namesake", name: "two-chords.gp" },
      { id: "file:there", name: "two-chords.gp" },
    ];
    expect(relinkScores(linked, scores)).toBe(linked);
  });

  test("the example in the README is read as it stands", () => {
    const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
    const example = readme.match(/```json\s([^`]*guitauri-routines[^`]*)```/)?.[1] ?? "";
    const read = readPack(example);
    if ("error" in read) {
      throw new Error(read.error);
    }
    const [routine] = read.routines;
    expect(routine.name).toBe("Week one");
    expect(routine.references).toHaveLength(1);
    expect(read.courses).toMatchObject([{ name: "First steps", routines: [routine.id] }]);
    expect(routine.goals.map((goal) => goal.kind)).toEqual(["changes", "speed", "strum", "check"]);
    expect(routine.items.map((item) => item.kind)).toEqual(["tuning", "piece", "strum", "changes", "changes", "piece", "timed"]);
    expect(routine.items.map((item) => "choose" in item && item.choose)).toEqual([false, false, false, false, true, false, false]);
    // Every piece it asks for is one the app has.
    const pieces = [...routine.items, ...routine.goals].flatMap((one) => ("piece" in one ? [one.piece] : []));
    expect(pieces.filter((id) => !BUILT_IN.some((piece) => piece.id === id))).toEqual([]);
    expect(routine.items[6].references).toEqual([
      { label: "The book", url: null, at: "p. 42" },
      { label: "Video", url: "https://example.com/v", at: "1:20" },
    ]);
    // Nothing in the example had to be put right: what it says is what was read.
    expect(routine).toMatchObject(JSON.parse(example).routines[0]);
  });

  test("an item may name its score by file name alone, and waits for it", () => {
    const text = JSON.stringify({
      format: PACK_FORMAT,
      routines: [{ items: [{ kind: "piece", pieceName: "riff.gp", mode: "tempo" }, { kind: "piece" }] }],
    });
    const read = readPack(text);
    if ("error" in read) {
      throw new Error(read.error);
    }
    expect(read.routines[0].items).toMatchObject([{ kind: "piece", piece: "", pieceName: "riff.gp", mode: "tempo" }]);
    const all = { routines: read.routines, courses: [], active: null };
    expect(relinkScores(all, [{ id: "file:riff", name: "riff.gp" }]).routines[0].items[0]).toMatchObject({
      piece: "file:riff",
    });
  });

  test("the file is named after the routine, in a way every system takes", () => {
    expect(packFileName("Week two")).toBe("Week two.guitauri.json");
    expect(packFileName('a/b\\c:d*e?f"g<h>i|j')).toBe("a b c d e f g h i j.guitauri.json");
    expect(packFileName("")).toBe("routine.guitauri.json");
  });
});

describe("the words of the interface", () => {
  const braces = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

  test("every message fills in the same things in every language", () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(braces(zhTW[key]), key).toEqual(braces(en[key]));
    }
  });

  test("what is given is filled in, and what is not is left to be seen", () => {
    expect(translate("en", "practice.bar", { bar: 3 })).toBe("Bar 3");
    expect(translate("en", "practice.bar")).toBe("Bar {bar}");
  });

  test("the language follows the system unless one is set", () => {
    const resolve = (language: Language, ...preferred: string[]) => resolveLocale(language, preferred);
    expect(resolve("auto", "zh-TW", "en-US")).toBe("zh-TW");
    expect(resolve("auto", "fr-FR", "en-GB")).toBe("en");
    expect(resolve("auto", "de-DE")).toBe("en");
    expect(resolve("en", "zh-TW")).toBe("en");
  });
});
