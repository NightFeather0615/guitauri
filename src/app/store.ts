/** What the screens share among themselves: where the app is, and what to practise how. */
import { batch, signal } from "@preact/signals";
import { findChord } from "../chords";
import type { Detail } from "../plan";
import {
  bars,
  endChanges,
  endPractice,
  endStrum,
  endTimed,
  endTuning,
  history,
  openPiece,
  piece,
  recording,
} from "./engine";
import { changesPairs, strumPatterns } from "./history";
import { BUILT_IN, builtIn, listFiles, type Piece } from "./library";
import {
  type Brought,
  type Course,
  loadRoutines,
  MAX_COURSES,
  MAX_ROUTINES,
  newId,
  relinkScores,
  type Routine,
  STRUM_BARS,
  STRUM_BPM,
  TUNING_CENTS,
  type RoutineItem,
  type Routines,
  saveRoutines,
  tidyCourses,
  withBrought,
  withoutCourse,
} from "./routine";

export type View =
  | "today"
  | "courses"
  | "course"
  | "library"
  | "practice"
  | "changes"
  | "strum"
  | "tuning"
  | "routine"
  | "timer"
  | "setup";

const VIEWS: readonly View[] = [
  "today",
  "courses",
  "course",
  "library",
  "practice",
  "changes",
  "strum",
  "tuning",
  "routine",
  "timer",
  "setup",
];

interface Route {
  view: View;
  /**
   * For the practice screen, the id of the piece; for counting changes, the
   * two chords with a plus sign between them; for a routine, its id; for
   * the timer, the id of the item that is timed.
   */
  arg: string;
}

function readHash(): Route {
  const [, view = "", ...rest] = location.hash.split("/");
  return {
    view: VIEWS.includes(view as View) ? (view as View) : "today",
    arg: decodeURIComponent(rest.join("/")),
  };
}

export const route = signal<Route>(readHash());

export function hrefTo(view: View, arg = ""): string {
  return `#/${view}${arg === "" ? "" : `/${encodeURIComponent(arg)}`}`;
}

/** The imported scores. */
export const files = signal<Piece[]>([]);

export async function refreshFiles(): Promise<void> {
  try {
    files.value = await listFiles();
  } catch {
    // Without a database there are only the built-in exercises.
    files.value = [];
  }
  // A score that was waited for may have come.
  keep(routines.value);
}

/** How the player has set the practice screen up. Bars count from zero. */
export interface Choice {
  mode: "wait" | "tempo";
  from: number;
  to: number;
  /** Speed in percent of the score's tempo. */
  speed: number;
  loop: boolean;
  autoSpeed: boolean;
  click: boolean;
  /** Tempo mode: whether the other tracks play along, and the part itself. */
  backing: boolean;
  guide: boolean;
  /** Tempo mode: whether the recording of the piece plays along instead. */
  recording: boolean;
  /** How many of the notes are asked for. */
  detail: Detail;
}

export const choice = signal<Choice>({
  mode: "wait",
  from: 0,
  to: 0,
  speed: 100,
  loop: false,
  autoSpeed: true,
  click: true,
  backing: false,
  guide: false,
  recording: false,
  detail: "all",
});

export function choose(patch: Partial<Choice>): void {
  choice.value = { ...choice.value, ...patch };
}

function findPiece(id: string): Piece {
  return builtIn(id) ?? files.value.find((one) => one.id === id) ?? BUILT_IN[0];
}

/** What a piece is to be set up with once it is open. */
let pending: Partial<Choice> = {};

/** Opens a piece on the practice screen, set up as given. */
export function practise(id: string, setup: Partial<Choice> = {}): void {
  pending = setup;
  if (piece.value?.id === id) {
    // The same piece again: only the setup changes.
    endPractice();
    choose({ from: 0, to: bars.value.length - 1, ...setup });
    pending = {};
  }
  location.hash = hrefTo("practice", id);
}

/** How the player has set the counting of chord changes up. */
export interface ChangesChoice {
  chords: [string, string];
  seconds: number;
  strict: boolean;
}

/** Begins with what was counted last, or with the first pair of the plan. */
function firstChangesChoice(): ChangesChoice {
  const last = changesPairs(history.value)[0];
  return last === undefined
    ? { chords: ["A", "D"], seconds: 60, strict: false }
    : { chords: last.chords, seconds: last.planned, strict: last.strict };
}

export const changesChoice = signal<ChangesChoice>(firstChangesChoice());

export function chooseChanges(patch: Partial<ChangesChoice>): void {
  changesChoice.value = { ...changesChoice.value, ...patch };
}

/** Opens the counting of chord changes, set up as given. */
export function practiseChanges(setup: Partial<ChangesChoice> = {}): void {
  endChanges();
  chooseChanges(setup);
  location.hash = hrefTo("changes", changesChoice.value.chords.join("+"));
}

/** How the player has set the strumming of a pattern up. */
export interface StrumChoice {
  pattern: string;
  beats: number;
  bpm: number;
  bars: number;
}

/** Begins with what was strummed last, or with a pattern most songs take. */
function firstStrumChoice(): StrumChoice {
  const last = strumPatterns(history.value)[0];
  return last === undefined
    ? { pattern: "D-DU-UDU", beats: 4, bpm: STRUM_BPM.first, bars: STRUM_BARS.first }
    : { pattern: last.pattern, beats: last.beats, bpm: last.bpm, bars: STRUM_BARS.first };
}

export const strumChoice = signal<StrumChoice>(firstStrumChoice());

export function chooseStrum(patch: Partial<StrumChoice>): void {
  strumChoice.value = { ...strumChoice.value, ...patch };
}

/** Opens the strumming of a pattern, set up as given. */
export function practiseStrum(setup: Partial<StrumChoice> = {}): void {
  endStrum();
  chooseStrum(setup);
  location.hash = hrefTo("strum");
}

/** How close a string has to be tuned on the tuning screen, in cents. */
export const tuningCents = signal(TUNING_CENTS.first);

/** Opens the tuning of the guitar. */
export function practiseTuning(cents: number = TUNING_CENTS.first): void {
  endTuning();
  tuningCents.value = cents;
  location.hash = hrefTo("tuning");
}

/** The routines the player has put together. */
export const routines = signal<Routines>(loadRoutines());

/**
 * Keeps the routines, with every item that waits for a score pointed at the
 * score once it is in the library.
 */
function keep(next: Routines): void {
  const linked = relinkScores(tidyCourses(next), files.value);
  if (linked !== routines.value) {
    routines.value = linked;
    saveRoutines(linked);
  }
}

/** The routine that the day is planned from, or null for the app's own plan. */
export function activeRoutine(): Routine | null {
  const { routines: all, active } = routines.value;
  return all.find((routine) => routine.id === active) ?? null;
}

/** Plans the day from a routine, or from what the app makes of the records. */
export function planFrom(id: string | null): void {
  keep({ ...routines.value, active: id });
}

/** Adds a routine and plans the day from it. Returns null when there are too many. */
export function addRoutine(name: string, items: RoutineItem[] = []): Routine | null {
  if (routines.value.routines.length >= MAX_ROUTINES) {
    return null;
  }
  const routine: Routine = { id: newId(), name, references: [], goals: [], items };
  keep({ ...routines.value, routines: [...routines.value.routines, routine], active: routine.id });
  return routine;
}

/**
 * Takes in what was read from a file. With `update`, a course that is there
 * under the same name is replaced; otherwise everything is added and the
 * day is planned from the first routine of it. Returns false, and takes
 * nothing, when there is no room.
 */
export function importRoutines(read: Brought, update = false): boolean {
  const next = read.routines.length === 0 ? null : withBrought(routines.value, read, update);
  if (next === null) {
    return false;
  }
  keep(next);
  return true;
}

/** Adds an empty course. Returns null when there are too many. */
export function addCourse(name: string): Course | null {
  if (routines.value.courses.length >= MAX_COURSES) {
    return null;
  }
  const course: Course = { id: newId(), name, routines: [] };
  keep({ ...routines.value, courses: [...routines.value.courses, course] });
  return course;
}

export function changeCourse(id: string, patch: Partial<Omit<Course, "id">>): void {
  keep({
    ...routines.value,
    courses: routines.value.courses.map((course) => (course.id === id ? { ...course, ...patch } : course)),
  });
}

/** Removes a course and the routines that are its parts. */
export function removeCourse(id: string): void {
  keep(withoutCourse(routines.value, id));
}

/** Makes a routine a part of a course, the last one, taking it out of any other. */
export function addToCourse(id: string, routine: string): void {
  keep({
    ...routines.value,
    courses: routines.value.courses.map((course) => ({
      ...course,
      routines:
        course.id === id
          ? [...course.routines.filter((one) => one !== routine), routine]
          : course.routines.filter((one) => one !== routine),
    })),
  });
}

/** Takes a routine out of its course. It stays, on its own. */
export function takeFromCourse(routine: string): void {
  keep({
    ...routines.value,
    courses: routines.value.courses.map((course) => ({
      ...course,
      routines: course.routines.filter((one) => one !== routine),
    })),
  });
}

export function changeRoutine(id: string, patch: Partial<Omit<Routine, "id">>): void {
  keep({
    ...routines.value,
    routines: routines.value.routines.map((routine) =>
      routine.id === id ? { ...routine, ...patch } : routine,
    ),
  });
}

export function removeRoutine(id: string): void {
  const { routines: all, active } = routines.value;
  keep({
    ...routines.value,
    routines: all.filter((routine) => routine.id !== id),
    active: active === id ? null : active,
  });
}

/** Brings what is open in line with the address. */
async function follow(): Promise<void> {
  const next = readHash();
  const left = route.value;
  route.value = next;
  if (left.view === "changes" && next.view !== "changes") {
    endChanges();
  }
  if (left.view === "strum" && next.view !== "strum") {
    endStrum();
  }
  if (left.view === "tuning" && next.view !== "tuning") {
    endTuning();
  }
  if (left.view === "timer" && (next.view !== "timer" || next.arg !== left.arg)) {
    endTimed();
  }
  if (next.view === "changes") {
    const named = next.arg.split("+");
    if (named.length === 2 && named.every((name) => findChord(name) !== undefined) && named[0] !== named[1]) {
      chooseChanges({ chords: [named[0], named[1]] });
    }
    return;
  }
  if (next.view !== "practice") {
    return;
  }
  const wanted = findPiece(next.arg === "" ? (piece.value?.id ?? "") : next.arg);
  if (piece.value?.id === wanted.id) {
    return;
  }
  await openPiece(wanted);
  batch(() => {
    // A piece that has a recording is played along to it, unless told otherwise.
    choose({
      from: 0,
      to: Math.max(0, bars.value.length - 1),
      recording: recording.value?.placement != null,
      ...pending,
    });
    pending = {};
  });
}

export async function startStore(): Promise<void> {
  await refreshFiles();
  window.addEventListener("hashchange", () => {
    void follow();
  });
  await follow();
}
