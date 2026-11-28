import * as alphaTab from "@coderline/alphatab";
import { type Chord, CHORDS, findChord } from "../chords";
import { chordCheckTex, EXERCISES } from "../exercises";
import { type MessageKey, t } from "./i18n";

/**
 * Something to practise: a built-in exercise, the check of a chord, or an
 * imported score.
 */
export interface Piece {
  /**
   * An exercise id, {@link chordCheckId} for the check of a chord, or
   * `file:` and a random id for an imported score.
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

const CHORD_CHECK = "chord-check:";

/**
 * Names the check of a chord: its strings picked one by one, then the chord
 * strummed. It is a piece like any other, made from the chord's fingering.
 */
export function chordCheckId(chord: string): string {
  return `${CHORD_CHECK}${chord}`;
}

/** The chord that a piece is the check of, if it is one. */
export function checkedChord(id: string): Chord | undefined {
  return id.startsWith(CHORD_CHECK) ? findChord(id.slice(CHORD_CHECK.length)) : undefined;
}

export const CHORD_PIECES: Piece[] = CHORDS.map((chord) => ({
  id: chordCheckId(chord.name),
  name: "",
  kind: "chord",
}));

/** Everything that can be practised without importing anything. */
export const BUILT_IN: Piece[] = [...EXERCISE_PIECES, ...CHORD_PIECES];

/**
 * What something that is practised is called: a built-in exercise and the
 * check of a chord in the language of the interface, anything else by the
 * name it was stored under.
 */
export function nameOf(id: string, stored: string): string {
  const chord = checkedChord(id);
  if (chord !== undefined) {
    return t("exercise.chordCheck", { chord: chord.name });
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
  const chord = checkedChord(id);
  const tex = chord === undefined ? EXERCISES.find((e) => e.id === id)?.tex : chordCheckTex(chord.frets);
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
