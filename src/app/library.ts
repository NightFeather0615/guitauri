import * as alphaTab from "@coderline/alphatab";
import { EXERCISES } from "../exercises";
import { type MessageKey, t } from "./i18n";

/** Something to practise: a built-in exercise or an imported score. */
export interface Piece {
  /** An exercise id, or `file:` and a random id for an imported score. */
  id: string;
  /** The name of an imported score. Exercises are named by {@link nameOf}. */
  name: string;
  kind: "exercise" | "file";
}

export const EXERCISE_PIECES: Piece[] = EXERCISES.map((exercise) => ({
  id: exercise.id,
  name: "",
  kind: "exercise",
}));

/**
 * What something that is practised is called: a built-in exercise in the
 * language of the interface, anything else by the name it was stored under.
 */
export function nameOf(id: string, stored: string): string {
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
  const exercise = EXERCISES.find((e) => e.id === id);
  if (exercise !== undefined) {
    const importer = new alphaTab.importer.AlphaTexImporter();
    importer.initFromString(exercise.tex, new alphaTab.Settings());
    return importer.readScore();
  }
  const file = await withStore<StoredFile | undefined>("readonly", (store) => store.get(id));
  if (file === undefined) {
    throw new Error("the score is not in the library any more");
  }
  return parse(new Uint8Array(file.bytes));
}
