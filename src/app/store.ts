/** What the screens share among themselves: where the app is, and what to practise how. */
import { batch, signal } from "@preact/signals";
import { findChord } from "../chords";
import { bars, endChanges, endPractice, endTimed, history, openPiece, piece } from "./engine";
import { changesPairs } from "./history";
import { EXERCISE_PIECES, listFiles, type Piece } from "./library";
import {
  loadRoutines,
  MAX_ROUTINES,
  newId,
  relinkScores,
  type Routine,
  type RoutineItem,
  type Routines,
  saveRoutines,
} from "./routine";

export type View = "today" | "library" | "practice" | "changes" | "routine" | "timer" | "setup";

const VIEWS: readonly View[] = ["today", "library", "practice", "changes", "routine", "timer", "setup"];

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
}

export const choice = signal<Choice>({
  mode: "wait",
  from: 0,
  to: 0,
  speed: 100,
  loop: false,
  autoSpeed: true,
  click: true,
});

export function choose(patch: Partial<Choice>): void {
  choice.value = { ...choice.value, ...patch };
}

function findPiece(id: string): Piece {
  return [...EXERCISE_PIECES, ...files.value].find((one) => one.id === id) ?? EXERCISE_PIECES[0];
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

/** The routines the player has put together. */
export const routines = signal<Routines>(loadRoutines());

/**
 * Keeps the routines, with every item that waits for a score pointed at the
 * score once it is in the library.
 */
function keep(next: Routines): void {
  const linked = relinkScores(next, files.value);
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
  const routine: Routine = { id: newId(), name, course: "", references: [], goals: [], items };
  keep({ routines: [...routines.value.routines, routine], active: routine.id });
  return routine;
}

/**
 * Takes in routines read from a file and plans the day from the first.
 * Returns false, and takes none, when there is no room for all of them.
 */
export function importRoutines(read: readonly Routine[]): boolean {
  const all = routines.value.routines;
  if (read.length === 0 || all.length + read.length > MAX_ROUTINES) {
    return false;
  }
  keep({ routines: [...all, ...read], active: read[0].id });
  return true;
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
  keep({ routines: all.filter((routine) => routine.id !== id), active: active === id ? null : active });
}

/** Brings what is open in line with the address. */
async function follow(): Promise<void> {
  const next = readHash();
  const left = route.value;
  route.value = next;
  if (left.view === "changes" && next.view !== "changes") {
    endChanges();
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
    choose({ from: 0, to: Math.max(0, bars.value.length - 1), ...pending });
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
