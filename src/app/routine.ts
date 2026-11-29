/**
 * Routines: lists of things to practise that the player puts together, each
 * with the time it is given and links to whatever goes with it. The plan for
 * a day can be taken from one.
 *
 * A routine is plain data. Whatever is read back, from storage or from a
 * file someone handed on, goes through {@link readRoutines}, which keeps
 * only what the app knows how to show: text of a bounded length, numbers in
 * range, and links that lead to the web and nowhere else.
 */
import { findChord } from "../chords";
import { patternText, readPattern } from "../dsp/strum";
import { readChordCheck } from "../exercises";

/**
 * Something to read or watch alongside what is practised: a lesson, a
 * video, a page of a book. It is pointed to and never kept, so that a
 * routine can follow a course without holding any of it.
 */
export interface Reference {
  /** What it is, in the player's words. */
  label: string;
  /**
   * An address beginning with `http://` or `https://`, or null for what is
   * not on the web.
   */
  url: string | null;
  /** Where in it to look, such as a time in a video. Shown, never used. */
  at: string;
}

interface ItemBase {
  /** Stays the same when the item is renamed; records are told by it. */
  id: string;
  /** The player's own name for it, or empty to name it after what is practised. */
  title: string;
  /** Minutes it is given. */
  minutes: number;
  /** A note to oneself. */
  note: string;
  references: Reference[];
}

/** A score or an exercise, played in one of the two modes. */
export interface PieceItem extends ItemBase {
  kind: "piece";
  /**
   * The id of the piece in the library, or empty for a score that is known
   * by its name alone and waited for.
   */
  piece: string;
  /**
   * What an imported score was called, or empty for a built-in exercise.
   * The id of a score means nothing on another device; by its name the
   * score is found again there, and can be named while it is missing.
   */
  pieceName: string;
  mode: "wait" | "tempo";
  /** Tempo mode: the speed to begin at, in percent, and whether to loop. */
  speed: number;
  loop: boolean;
  /**
   * For the check of a chord: whether the chord is the player's to choose
   * each time, such as the one that goes worst. The piece is then where to
   * begin, and the check of any chord is the item practised.
   */
  choose: boolean;
}

/** Counting the changes between two chords. */
export interface ChangesItem extends ItemBase {
  kind: "changes";
  chords: [string, string];
  seconds: number;
  strict: boolean;
  /**
   * Whether the two chords are the player's to choose each time, such as
   * the slowest pair. The chords are then where to begin, and changes
   * between any two are the item practised.
   */
  choose: boolean;
}

/** Practice that the app does not judge: the time is kept, nothing more. */
export interface TimedItem extends ItemBase {
  kind: "timed";
  /** Beats a minute of the metronome that goes with it, or null for none. */
  bpm: number | null;
  /**
   * Beats to a bar of that metronome, the first of which is marked: 4 as a
   * rule, 3 for a waltz, 6 for six eighths at a tempo counted in eighths.
   */
  beats: number;
}

/** A strumming pattern played along with the metronome, judged by its rhythm alone. */
export interface StrumItem extends ItemBase {
  kind: "strum";
  /** The pattern as it is written, a character to a place, and the beats of its bar. */
  pattern: string;
  beats: number;
  /**
   * Beats a minute, or null when the tempo is the player's to choose each
   * time: it then begins where the pattern was strummed last.
   */
  bpm: number | null;
  /** Bars a run of it lasts. */
  bars: number;
}

/** Tuning the guitar: done once every string was heard in tune. */
export interface TuningItem extends ItemBase {
  kind: "tuning";
  /** How close to its pitch a string has to be, in cents. */
  cents: number;
}

export type RoutineItem = PieceItem | ChangesItem | TimedItem | StrumItem | TuningItem;

/** So many changes a minute between two chords. The records say whether it is reached. */
export interface ChangesGoal {
  id: string;
  kind: "changes";
  chords: [string, string];
  perMinute: number;
}

/** Something only the player can tell, such as knowing a chord by heart. */
export interface CheckGoal {
  id: string;
  kind: "check";
  label: string;
  /** Whether the player ticked it off. */
  met: boolean;
}

/**
 * A piece played in tempo mode at a speed. It is reached by a pass at that
 * speed that went well, as the records tell.
 */
export interface SpeedGoal {
  id: string;
  kind: "speed";
  /** The piece and, for a score, its name: as in {@link PieceItem}. */
  piece: string;
  pieceName: string;
  /** In percent of the tempo of the score. */
  speed: number;
}

/**
 * A strumming pattern at a tempo. It is reached by a run at that tempo or
 * faster that went well, as the records tell.
 */
export interface StrumGoal {
  id: string;
  kind: "strum";
  pattern: string;
  beats: number;
  bpm: number;
}

/**
 * What a routine works towards before the next one is taken up. Goals show
 * how far the player is; they never keep anyone from going on.
 */
export type Goal = ChangesGoal | SpeedGoal | StrumGoal | CheckGoal;

export interface Routine {
  id: string;
  name: string;
  /** What the routine as a whole goes with, such as the lessons of a week. */
  references: Reference[];
  goals: Goal[];
  items: RoutineItem[];
}

/**
 * A course: routines that follow each other, the way the weeks or modules
 * of a course of lessons do. A routine knows nothing of it; the course names
 * its parts, and a routine is a part of one course at most.
 */
export interface Course {
  id: string;
  name: string;
  /** The ids of its routines, in the order they are taken up. */
  routines: string[];
}

/** The routines of the player, their courses, and which routine the day is planned from. */
export interface Routines {
  routines: Routine[];
  courses: Course[];
  /** The id of a routine, or null for the plan the app makes itself. */
  active: string | null;
}

export const MAX_ROUTINES = 200;
export const MAX_COURSES = 30;
export const MAX_ITEMS = 40;
export const MAX_GOALS = 40;
export const MAX_PER_MINUTE = 200;
/** Most beats to a bar of the metronome of a timed item. */
export const MAX_BEATS = 12;
/** The tempos a pattern can be strummed at, the bars of a run, and how close a string is tuned. */
export const STRUM_BPM = { least: 40, most: 200, first: 80 };
export const STRUM_BARS = { least: 1, most: 64, first: 8 };
export const TUNING_CENTS = { least: 2, most: 25, first: 5 };
/** References an item may have, and those of a routine, which names its lessons. */
export const MAX_REFERENCES = 8;
export const MAX_LESSONS = 24;
export const MAX_MINUTES = 120;

/** Longest name, title or label, longest note, address and place. */
const MAX_NAME = 120;
const MAX_NOTE = 2000;
const MAX_URL = 2000;
const MAX_PLACE = 40;

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** An id that nothing else has. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return Array.from(bytes, (byte) => byte.toString(36).padStart(2, "0")).join("");
}

/** Identifies the time spent on a timed item in the records. */
export function timedSource(item: string): string {
  return `item:${item}`;
}

/**
 * The address as a link may carry it, or null when it leads anywhere but
 * to the web. A link is the one thing in a routine that acts when pressed,
 * so nothing like `javascript:` or `file:` gets through.
 */
export function readUrl(text: string): string | null {
  if (text.length > MAX_URL) {
    return null;
  }
  try {
    const url = new URL(text);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** An address as it was typed, with `https://` put before a bare one. */
export function completeUrl(typed: string): string {
  const text = typed.trim();
  return text === "" || /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
}

function text(value: unknown, longest: number): string {
  return typeof value === "string" ? value.trim().slice(0, longest) : "";
}

function whole(value: unknown, least: number, most: number, otherwise: number): number {
  const number = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : otherwise;
  return Math.max(least, Math.min(most, number));
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** The id that was stored, or a new one when it is unusable or taken. */
function readId(value: unknown, taken: Set<string>): string {
  const id = typeof value === "string" && ID.test(value) && !taken.has(value) ? value : newId();
  taken.add(id);
  return id;
}

/**
 * A reference as it may be kept, or null. One whose address is refused is
 * dropped whole: its label would promise a link that is not there.
 */
export function readReference(value: unknown): Reference | null {
  const fields = record(value);
  if (fields === null) {
    return null;
  }
  const label = text(fields.label, MAX_NAME);
  const typed = typeof fields.url === "string" ? fields.url.trim() : "";
  const url = typed === "" ? null : readUrl(typed);
  if ((typed !== "" && url === null) || (url === null && label === "")) {
    return null;
  }
  return { label, url, at: text(fields.at, MAX_PLACE) };
}

function readReferences(value: unknown, most = MAX_REFERENCES): Reference[] {
  return list(value)
    .map(readReference)
    .filter((reference) => reference !== null)
    .slice(0, most);
}

/** Two different chords the app knows, or null. */
function readChords(value: unknown): [string, string] | null {
  const chords = list(value);
  const [first, second] = chords;
  return chords.length === 2 &&
    typeof first === "string" &&
    typeof second === "string" &&
    first !== second &&
    findChord(first) !== undefined &&
    findChord(second) !== undefined
    ? [first, second]
    : null;
}

/** A strumming pattern and the beats of its bar as written, or null when they are none. */
function readStrokes(written: unknown, beats: unknown): { pattern: string; beats: number } | null {
  const pattern = readPattern(text(written, 64), whole(beats, 1, MAX_BEATS, 4));
  return pattern === undefined ? null : { pattern: patternText(pattern), beats: pattern.beats };
}

/** A goal as the app understands it, or null when it is of no known kind. */
function readGoal(value: unknown, taken: Set<string>): Goal | null {
  const fields = record(value);
  if (fields?.kind === "strum") {
    const strokes = readStrokes(fields.pattern, fields.beats);
    return strokes === null
      ? null
      : {
          id: readId(fields.id, taken),
          kind: "strum",
          ...strokes,
          bpm: whole(fields.bpm, STRUM_BPM.least, STRUM_BPM.most, STRUM_BPM.first),
        };
  }
  if (fields?.kind === "changes") {
    const chords = readChords(fields.chords);
    return chords === null
      ? null
      : {
          id: readId(fields.id, taken),
          kind: "changes",
          chords,
          perMinute: whole(fields.perMinute, 1, MAX_PER_MINUTE, 30),
        };
  }
  if (fields?.kind === "speed") {
    const piece = text(fields.piece, 200);
    const pieceName = text(fields.pieceName, 200);
    return piece === "" && pieceName === ""
      ? null
      : {
          id: readId(fields.id, taken),
          kind: "speed",
          piece,
          pieceName,
          speed: whole(fields.speed, 20, 200, 100),
        };
  }
  if (fields?.kind === "check") {
    const label = text(fields.label, MAX_NAME);
    return label === ""
      ? null
      : { id: readId(fields.id, taken), kind: "check", label, met: fields.met === true };
  }
  return null;
}

/** An item as the app understands it, or null when it is of no known kind. */
function readItem(value: unknown, taken: Set<string>): RoutineItem | null {
  const fields = record(value);
  if (fields === null) {
    return null;
  }
  const base = (minutes: number): ItemBase => ({
    id: readId(fields.id, taken),
    title: text(fields.title, MAX_NAME),
    minutes: whole(fields.minutes, 1, MAX_MINUTES, minutes),
    note: text(fields.note, MAX_NOTE),
    references: readReferences(fields.references),
  });
  if (fields.kind === "piece") {
    const piece = text(fields.piece, 200);
    const pieceName = text(fields.pieceName, 200);
    if (piece === "" && pieceName === "") {
      return null;
    }
    return {
      ...base(5),
      kind: "piece",
      piece,
      pieceName,
      mode: fields.mode === "tempo" ? "tempo" : "wait",
      speed: whole(fields.speed, 20, 200, 100),
      loop: fields.loop === true,
      choose: fields.choose === true && readChordCheck(piece) !== undefined,
    };
  }
  if (fields.kind === "changes") {
    const chords = readChords(fields.chords);
    if (chords === null) {
      return null;
    }
    return {
      ...base(2),
      kind: "changes",
      chords,
      seconds: whole(fields.seconds, 10, 600, 60),
      strict: fields.strict === true,
      choose: fields.choose === true,
    };
  }
  if (fields.kind === "strum") {
    const strokes = readStrokes(fields.pattern, fields.beats);
    return strokes === null
      ? null
      : {
          ...base(3),
          kind: "strum",
          ...strokes,
          // Left out, the tempo is the first one; only stated as none is it the player's.
          bpm: fields.bpm === null ? null : whole(fields.bpm, STRUM_BPM.least, STRUM_BPM.most, STRUM_BPM.first),
          bars: whole(fields.bars, STRUM_BARS.least, STRUM_BARS.most, STRUM_BARS.first),
        };
  }
  if (fields.kind === "tuning") {
    return {
      ...base(2),
      kind: "tuning",
      cents: whole(fields.cents, TUNING_CENTS.least, TUNING_CENTS.most, TUNING_CENTS.first),
    };
  }
  if (fields.kind === "timed") {
    return {
      ...base(5),
      kind: "timed",
      bpm: typeof fields.bpm === "number" ? whole(fields.bpm, 30, 300, 80) : null,
      beats: whole(fields.beats, 1, MAX_BEATS, 4),
    };
  }
  return null;
}

/**
 * Routines and their courses as the app understands them, from whatever was
 * stored. What is not understood is left out rather than guessed at. Ids
 * are made to differ across all routines, since an item is found by its id
 * alone.
 *
 * Courses come in two ways. As they are kept, they are listed with the ids
 * of their routines. In a file, and in what was kept before courses were
 * things of their own, a routine names the title of its course, or the file
 * names one for all its routines: routines of one title then make a course,
 * in the order they stand.
 */
export function readRoutines(stored: unknown): Routines {
  const fields = record(stored);
  const taken = new Set<string>();
  const routines: Routine[] = [];
  /** For each routine, the id it was stored under and the title of its course, if it named one. */
  const stated: { id: unknown; title: string }[] = [];
  for (const one of list(fields?.routines).slice(0, MAX_ROUTINES)) {
    const routine = record(one);
    if (routine === null) {
      continue;
    }
    stated.push({ id: routine.id, title: text(routine.course, MAX_NAME) || text(fields?.course, MAX_NAME) });
    routines.push({
      id: readId(routine.id, taken),
      name: text(routine.name, MAX_NAME),
      references: readReferences(routine.references, MAX_LESSONS),
      goals: list(routine.goals)
        .map((goal) => readGoal(goal, taken))
        .filter((goal) => goal !== null)
        .slice(0, MAX_GOALS),
      items: list(routine.items)
        .map((item) => readItem(item, taken))
        .filter((item) => item !== null)
        .slice(0, MAX_ITEMS),
    });
  }
  const courses: Course[] = [];
  /** The routines that are a part of a course already. */
  const placed = new Set<string>();
  for (const one of list(fields?.courses).slice(0, MAX_COURSES)) {
    const course = record(one);
    if (course === null) {
      continue;
    }
    const parts: string[] = [];
    for (const named of list(course.routines)) {
      // The routine that was stored under the id, under whatever id it has now.
      const at = stated.findIndex((one) => one.id === named && typeof named === "string");
      if (at >= 0 && !placed.has(routines[at].id)) {
        placed.add(routines[at].id);
        parts.push(routines[at].id);
      }
    }
    courses.push({ id: readId(course.id, taken), name: text(course.name, MAX_NAME), routines: parts });
  }
  const titled = new Map<string, Course>();
  routines.forEach((routine, at) => {
    const { title } = stated[at];
    if (title === "" || placed.has(routine.id)) {
      return;
    }
    let course = titled.get(title);
    if (course === undefined && courses.length < MAX_COURSES) {
      course = { id: readId(undefined, taken), name: title, routines: [] };
      titled.set(title, course);
      courses.push(course);
    }
    course?.routines.push(routine.id);
    placed.add(routine.id);
  });
  const active = routines.find((routine) => routine.id === fields?.active);
  return { routines, courses, active: active?.id ?? null };
}

/** The course that a routine is a part of, or null. */
export function courseOf(all: Routines, id: string): Course | null {
  return all.courses.find((course) => course.routines.includes(id)) ?? null;
}

/**
 * The routines with their courses put right: no course names a routine that
 * is not there, and none names one that an earlier course has. Returns what
 * it was given when there is nothing to put right.
 */
export function tidyCourses(all: Routines): Routines {
  const there = new Set(all.routines.map((routine) => routine.id));
  const placed = new Set<string>();
  let changed = false;
  const courses = all.courses.map((course) => {
    const parts = course.routines.filter((id) => {
      const stays = there.has(id) && !placed.has(id);
      placed.add(id);
      return stays;
    });
    if (parts.length === course.routines.length) {
      return course;
    }
    changed = true;
    return { ...course, routines: parts };
  });
  return changed ? { ...all, courses } : all;
}

/** What a file brings: routines, and the courses that some of them are parts of. */
export interface Brought {
  routines: Routine[];
  courses: Course[];
}

/** The courses that are there under the name of one that a file brings. */
export function coursesAgain(all: Routines, brought: Brought): Course[] {
  return all.courses.filter((course) => brought.courses.some((one) => one.name === course.name));
}

/**
 * The routines with what a file brings taken in, or null when there is no
 * room for it.
 *
 * With `update`, a course that is there under the same name is replaced by
 * the one brought: its routines go, the new ones take their place, and what
 * the player had made of it is kept as far as it can be told. Goals that
 * were ticked off stay ticked off where the part at the same place has a
 * goal of the same words, and a day that was planned from one of its parts
 * is planned from the part at the same place.
 *
 * Otherwise everything brought is added, and the day is planned from the
 * first routine of it.
 */
export function withBrought(all: Routines, brought: Brought, update: boolean): Routines | null {
  let routines = [...all.routines];
  let courses = [...all.courses];
  let active = all.active;
  const replaced = new Set<string>();
  for (const course of brought.courses) {
    const old = update ? courses.find((one) => one.name === course.name && !replaced.has(one.id)) : undefined;
    if (old === undefined) {
      courses.push(course);
      continue;
    }
    replaced.add(course.id);
    const before = old.routines.map((id) => routines.find((routine) => routine.id === id));
    const parts = course.routines.map((id, place) => {
      const part = brought.routines.find((routine) => routine.id === id);
      const was = before[place];
      return part === undefined || was === undefined
        ? part
        : {
            ...part,
            goals: part.goals.map((goal) =>
              goal.kind === "check"
                ? { ...goal, met: was.goals.some((one) => one.kind === "check" && one.label === goal.label && one.met) }
                : goal,
            ),
          };
    });
    const at = active === null ? -1 : old.routines.indexOf(active);
    if (at >= 0) {
      active = course.routines[Math.min(at, course.routines.length - 1)] ?? null;
    }
    routines = routines.filter((routine) => !old.routines.includes(routine.id));
    courses = courses.map((one) => (one.id === old.id ? course : one));
    // The parts are put where they belong below; here only what replaces them is kept.
    brought = { ...brought, routines: brought.routines.map((routine) => parts.find((part) => part?.id === routine.id) ?? routine) };
  }
  routines = [...routines, ...brought.routines];
  if (routines.length > MAX_ROUTINES || courses.length > MAX_COURSES) {
    return null;
  }
  if (replaced.size === 0) {
    active = brought.routines[0]?.id ?? active;
  }
  return { routines, courses, active };
}

/** The routines without a course and the routines that are its parts. */
export function withoutCourse(all: Routines, id: string): Routines {
  const course = all.courses.find((one) => one.id === id);
  if (course === undefined) {
    return all;
  }
  return {
    routines: all.routines.filter((routine) => !course.routines.includes(routine.id)),
    courses: all.courses.filter((one) => one.id !== id),
    active: all.active !== null && course.routines.includes(all.active) ? null : all.active,
  };
}

/** The routines that are the parts of a course, in their order. */
export function partsOf(all: Routines, course: Course): Routine[] {
  return course.routines.flatMap((id) => all.routines.find((routine) => routine.id === id) ?? []);
}

/** A new item of a kind, set up the way most are wanted. */
export function newItem(kind: RoutineItem["kind"], piece: string): RoutineItem {
  const base = { id: newId(), title: "", note: "", references: [] };
  if (kind === "piece") {
    return { ...base, kind, minutes: 5, piece, pieceName: "", mode: "wait", speed: 100, loop: true, choose: false };
  }
  if (kind === "changes") {
    return { ...base, kind, minutes: 2, chords: ["A", "D"], seconds: 60, strict: false, choose: false };
  }
  if (kind === "strum") {
    // Down on every beat and on some of the ups: a pattern most songs take.
    return { ...base, kind, minutes: 3, pattern: "D-DU-UDU", beats: 4, bpm: STRUM_BPM.first, bars: STRUM_BARS.first };
  }
  if (kind === "tuning") {
    return { ...base, kind, minutes: 2, cents: TUNING_CENTS.first };
  }
  return { ...base, kind, minutes: 5, bpm: null, beats: 4 };
}

/**
 * A new goal of a kind. `what` is the piece of a goal for a speed, and
 * what a goal to tick off says.
 */
export function newGoal(kind: Goal["kind"], what = ""): Goal {
  if (kind === "changes") {
    return { id: newId(), kind, chords: ["A", "D"], perMinute: 30 };
  }
  if (kind === "strum") {
    return { id: newId(), kind, pattern: "D-DU-UDU", beats: 4, bpm: STRUM_BPM.first };
  }
  return kind === "speed"
    ? { id: newId(), kind, piece: what, pieceName: "", speed: 100 }
    : { id: newId(), kind, label: what, met: false };
}

/** The routine that follows one in its course, or null. */
export function nextInCourse(all: Routines, id: string): Routine | null {
  const course = courseOf(all, id);
  const next = course?.routines[course.routines.indexOf(id) + 1];
  return all.routines.find((routine) => routine.id === next) ?? null;
}

/** The item with an id, and the routine it is in, or null. */
export function findItem(
  all: Routines,
  id: string,
): { routine: Routine; item: RoutineItem } | null {
  for (const routine of all.routines) {
    const item = routine.items.find((one) => one.id === id);
    if (item !== undefined) {
      return { routine, item };
    }
  }
  return null;
}

/**
 * The routines with every item and every goal for a score that is not in
 * the library pointed at the score of the same name, if there is one.
 * Returns what it was given when nothing changes.
 */
export function relinkScores(all: Routines, scores: readonly { id: string; name: string }[]): Routines {
  let changed = false;
  const relink = <T extends { piece: string; pieceName: string }>(one: T): T => {
    if (one.pieceName === "" || scores.some((score) => score.id === one.piece)) {
      return one;
    }
    const found = scores.find((score) => score.name === one.pieceName);
    if (found === undefined) {
      return one;
    }
    changed = true;
    return { ...one, piece: found.id };
  };
  const routines = all.routines.map((routine) => ({
    ...routine,
    goals: routine.goals.map((goal) => (goal.kind === "speed" ? relink(goal) : goal)),
    items: routine.items.map((item) => (item.kind === "piece" ? relink(item) : item)),
  }));
  return changed ? { ...all, routines } : all;
}

const KEY = "guitauri.routines";

export function loadRoutines(): Routines {
  try {
    return readRoutines(JSON.parse(localStorage.getItem(KEY) ?? "{}"));
  } catch {
    return { routines: [], courses: [], active: null };
  }
}

export function saveRoutines(routines: Routines): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(routines));
  } catch {
    // Without storage the routines last for this visit.
  }
}
