import * as alphaTab from "@coderline/alphatab";
import { CHORDS } from "../chords";
import {
  barsText,
  chordCheckId,
  chordCheckTex,
  EXERCISES,
  fingeringText,
  progressionTex,
  readChordCheck,
  readProgression,
} from "../exercises";
import { type MessageKey, t } from "./i18n";

/**
 * Something to practise: a built-in exercise, the check of a chord or a
 * progression of chords, or an imported score.
 */
export interface Piece {
  /**
   * An exercise id, `chordCheckId` for the check of a chord, `progressionId`
   * for chords to play in turn, or `file:` and a random id for an imported
   * score.
   */
  id: string;
  /** The name of an imported score. The others are named by {@link nameOf}. */
  name: string;
  kind: "exercise" | "chord" | "file";
}

export const EXERCISE_PIECES: Piece[] = EXERCISES.map((exercise) => ({
  id: exercise.id,
  name: "",
  kind: "exercise",
}));

/**
 * The checks of the chords as they are usually fingered. A check is a piece
 * like any other, made from a fingering: its strings picked one by one, then
 * the chord strummed.
 */
export const CHORD_PIECES: Piece[] = CHORDS.map((chord) => ({
  id: chordCheckId(chord.name),
  name: "",
  kind: "chord",
}));

/** What is listed of all that can be practised without importing anything. */
export const BUILT_IN: Piece[] = [...EXERCISE_PIECES, ...CHORD_PIECES];

/**
 * The piece with an id among what needs no importing, if there is one. The
 * check of a chord in another fingering than the usual is not listed, nor
 * is any progression of chords, and they are pieces all the same.
 */
export function builtIn(id: string): Piece | undefined {
  return (
    BUILT_IN.find((piece) => piece.id === id) ??
    (readChordCheck(id) === undefined && readProgression(id) === undefined
      ? undefined
      : { id, name: "", kind: "chord" })
  );
}

/** Bars of a progression that its name spells out, before it is cut short. */
const BARS_NAMED = 48;

/**
 * What something that is practised is called: a built-in exercise and the
 * check of a chord in the language of the interface, anything else by the
 * name it was stored under.
 */
export function nameOf(id: string, stored: string): string {
  const check = readChordCheck(id);
  if (check !== undefined) {
    return check.usual
      ? t("exercise.chordCheck", { chord: check.chord.name })
      : t("exercise.chordCheckAs", { chord: check.chord.name, frets: fingeringText(check.frets) });
  }
  const progression = readProgression(id);
  if (progression !== undefined) {
    const bars = barsText(progression, " ").replaceAll("*", " ×");
    const chords = bars.length > BARS_NAMED ? `${bars.slice(0, bars.lastIndexOf(" ", BARS_NAMED))} …` : bars;
    return t("exercise.progression", { chords });
  }
  return EXERCISES.some((exercise) => exercise.id === id) ? t(`exercise.${id}` as MessageKey) : stored;
}

/** An imported score as it is stored. */
interface StoredFile {
  id: string;
  name: string;
  addedAt: number;
  bytes: ArrayBuffer;
}

const STORE = "scores";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("guitauri", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Runs one request against the store of imported scores. */
async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(database.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

/** The imported scores, oldest first. */
export async function listFiles(): Promise<Piece[]> {
  const files = await withStore<StoredFile[]>("readonly", (store) => store.getAll());
  return files
    .sort((a, b) => a.addedAt - b.addedAt)
    .map((file) => ({ id: file.id, name: file.name, kind: "file" }));
}

/**
 * Stores a score file. The file is parsed first, so that one that cannot be
 * read is turned down here and not when it is to be played.
 */
export async function addFile(name: string, bytes: ArrayBuffer): Promise<Piece> {
  parse(new Uint8Array(bytes));
  const id = `file:${crypto.randomUUID()}`;
  const title = name.replace(/\.[^.]+$/, "");
  await withStore("readwrite", (store) =>
    store.put({ id, name: title, addedAt: Date.now(), bytes } satisfies StoredFile),
  );
  return { id, name: title, kind: "file" };
}

export async function removeFile(id: string): Promise<void> {
  await withStore("readwrite", (store) => store.delete(id));
}

function parse(bytes: Uint8Array): alphaTab.model.Score {
  return alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, new alphaTab.Settings());
}

/** Reads the score of a piece. */
export async function loadScore(id: string): Promise<alphaTab.model.Score> {
  const check = readChordCheck(id);
  const progression = readProgression(id);
  const tex =
    check !== undefined
      ? chordCheckTex(check.frets)
      : progression !== undefined
        ? progressionTex(progression)
        : EXERCISES.find((e) => e.id === id)?.tex;
  if (tex !== undefined) {
    const importer = new alphaTab.importer.AlphaTexImporter();
    importer.initFromString(tex, new alphaTab.Settings());
    return importer.readScore();
  }
  const file = await withStore<StoredFile | undefined>("readonly", (store) => store.get(id));
  if (file === undefined) {
    throw new Error("the score is not in the library any more");
  }
  return parse(new Uint8Array(file.bytes));
}
