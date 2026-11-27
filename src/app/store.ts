/** What the screens share among themselves: where the app is, and what to practise how. */
import { batch, signal } from "@preact/signals";
import { bars, endPractice, openPiece, piece } from "./engine";
import { EXERCISE_PIECES, listFiles, type Piece } from "./library";

export type View = "today" | "library" | "practice" | "setup";

const VIEWS: readonly View[] = ["today", "library", "practice", "setup"];

interface Route {
  view: View;
  /** For the practice screen: the id of the piece. */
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

/** Brings the open piece in line with the address. */
async function follow(): Promise<void> {
  const next = readHash();
  route.value = next;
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
