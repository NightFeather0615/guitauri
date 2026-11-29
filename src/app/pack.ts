/**
 * Routines as a file, to hand on or to keep. The file is plain data: what
 * to practise, for how long, and where the lessons are. It carries no
 * scores and nothing of what its links lead to.
 *
 * A file may come from anyone, so reading one keeps only what
 * {@link readRoutines} lets through, and gives everything new ids, so that
 * it neither replaces what is there nor takes over its records.
 */
import { type Brought, newId, readRoutines, type Routine } from "./routine";

/**
 * What a file says it is. The number goes up when an older app would not
 * read all that a file holds: 2 brought courses and goals, 3 more chords
 * to count changes between, 4 the checks of chords and goals for a speed,
 * 5 checks in a fingering of one's own and chords left to the player, 6
 * the metre of a metronome and progressions of chords, 7 strumming and
 * tuning, 8 strumming at a tempo left to the player.
 */
export const PACK_FORMAT = "guitauri-routines/8";

const FAMILY = "guitauri-routines/";

/** The formats that are read: this one and those before it, which it holds. */
const READ = new Set([
  PACK_FORMAT,
  "guitauri-routines/7",
  "guitauri-routines/6",
  "guitauri-routines/5",
  "guitauri-routines/4",
  "guitauri-routines/3",
  "guitauri-routines/2",
  "guitauri-routines/1",
]);

/** Longest file that is read, in characters. A routine is a few thousand. */
export const MAX_PACK_SIZE = 1_000_000;

/** Why a file was not read. */
export type PackError = "tooLarge" | "notJson" | "notPack" | "newer" | "empty";

/** A routine as a plan to follow, without what someone has made of it. */
function fresh(routine: Routine): Routine {
  return {
    ...routine,
    goals: routine.goals.map((goal) => (goal.kind === "check" ? { ...goal, met: false } : goal)),
  };
}

/**
 * The text of a file holding the given routines. With the name of a course,
 * they are the parts of that course, in their order.
 */
export function writePack(routines: readonly Routine[], course = ""): string {
  const held = { format: PACK_FORMAT, ...(course === "" ? {} : { course }), routines: routines.map(fresh) };
  return `${JSON.stringify(held, null, 2)}\n`;
}

/** What a file holds, as new routines and courses, or why it could not be read. */
export function readPack(text: string): Brought | { error: PackError } {
  if (text.length > MAX_PACK_SIZE) {
    return { error: "tooLarge" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: "notJson" };
  }
  const format =
    typeof parsed === "object" && parsed !== null ? (parsed as { format?: unknown }).format : undefined;
  if (typeof format !== "string" || !format.startsWith(FAMILY)) {
    return { error: "notPack" };
  }
  if (!READ.has(format)) {
    return { error: "newer" };
  }
  const read = readRoutines(parsed);
  /** For each routine as it was read, the id it is given here. */
  const renamed = new Map(read.routines.map((routine) => [routine.id, newId()]));
  const routines = read.routines.map((routine) => ({
    ...routine,
    id: renamed.get(routine.id) ?? newId(),
    goals: fresh(routine).goals.map((goal) => ({ ...goal, id: newId() })),
    items: routine.items.map((item) => ({ ...item, id: newId() })),
  }));
  const courses = read.courses.map((course) => ({
    id: newId(),
    name: course.name,
    routines: course.routines.flatMap((id) => renamed.get(id) ?? []),
  }));
  return routines.length === 0 ? { error: "empty" } : { routines, courses };
}

/** A name for the file of a routine or a course, from its own name. */
export function packFileName(called: string): string {
  const name = called
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .trim()
    .slice(0, 60);
  return `${name === "" ? "routine" : name}.guitauri.json`;
}
