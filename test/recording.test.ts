/** What is kept of a recording, what its stems are called, and what of it a stretch of the score plays. */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { audioAmong, type Placement, readKept, type Recording, segmentOf, stemNames, writeKept } from "../src/app/recording";

const placed = (offset: number, bpm = 120): Placement => ({ bpm, offset, drift: 0, standsOut: 4, byHand: false });

describe("the names of stems", () => {
  test("leave out what all the files begin with", () => {
    expect(
      stemNames(["Some_Song_a1B2c3_vocals.wav", "Some_Song_a1B2c3_drums.wav", "Some_Song_a1B2c3_guitar.wav"]),
    ).toEqual(["vocals", "drums", "guitar"]);
  });

  test("leave out what they end with, and the folder they were in", () => {
    expect(stemNames(["stems/drums (song).mp3", "stems/bass (song).mp3"])).toEqual(["drums", "bass"]);
  });

  test("only break between words", () => {
    expect(stemNames(["song_bass.wav", "song_brass.wav"])).toEqual(["bass", "brass"]);
    expect(stemNames(["vocals.wav", "drums.wav"])).toEqual(["vocals", "drums"]);
    expect(stemNames(["track1.wav", "track2.wav"])).toEqual(["track1", "track2"]);
  });

  test("keep a single file as it is called, and a name that would be empty", () => {
    expect(stemNames(["The whole song.flac"])).toEqual(["The whole song"]);
    expect(stemNames(["song.wav", "song_guitar.wav"])).toEqual(["song", "song_guitar"]);
    expect(stemNames([])).toEqual([]);
  });
});

describe("what a stretch of the score plays of a recording", () => {
  test("begins where the bar lies in it", () => {
    // The first bar 2 s in; the stretch begins 16 quarter notes on, at 120.
    expect(segmentOf(placed(2), 16, 8, 200)).toEqual({ delay: 0, from: 10, length: 8 });
  });

  test("sets in late when the recording begins after the stretch does", () => {
    const part = segmentOf(placed(-1.5), 0, 8, 200);
    expect(part).toEqual({ delay: 1.5, from: 0, length: 6.5 });
  });

  test("ends with the recording", () => {
    expect(segmentOf(placed(0), 0, 8, 5)).toEqual({ delay: 0, from: 0, length: 5 });
  });

  test("is nothing when the recording is over, or has not begun before the stretch ends", () => {
    expect(segmentOf(placed(0), 480, 8, 200).length).toBe(0);
    expect(segmentOf(placed(-20), 0, 8, 200).length).toBe(0);
  });

  test("goes by the tempo of the recording", () => {
    expect(segmentOf(placed(0, 60), 16, 4, 200).from).toBe(16);
  });
});

describe("what is kept of a recording", () => {
  let store: Record<string, string>;

  beforeEach(() => {
    store = {};
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => store[key] ?? null,
        setItem: (key: string, value: string) => {
          store[key] = value;
        },
      },
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, "localStorage");
  });

  const recording: Recording = {
    stems: [
      { id: "a", name: "drums", on: true },
      { id: "b", name: "guitar", on: false },
    ],
    placement: { ...placed(-1.534, 130), byHand: true },
  };

  test("comes back as it was written, piece by piece", () => {
    writeKept("file:one", recording);
    writeKept("file:two", { stems: [], placement: null });
    expect(readKept("file:one")).toEqual({ placement: recording.placement, off: ["b"] });
    expect(readKept("file:two")).toEqual({ placement: null, off: [] });
    expect(readKept("file:three")).toEqual({ placement: null, off: [] });
  });

  test("is forgotten with the recording", () => {
    writeKept("file:one", recording);
    writeKept("file:one", null);
    expect(readKept("file:one")).toEqual({ placement: null, off: [] });
    expect(store["guitauri.recordings"]).toBe("{}");
  });

  test("is read with care", () => {
    store["guitauri.recordings"] = JSON.stringify({
      a: { placement: { bpm: 0, offset: 1 }, off: "all" },
      b: { placement: { bpm: 120, offset: "soon" } },
      c: { placement: { bpm: 96.5, offset: 0.25, byHand: "yes" }, off: ["x", 3] },
      d: 7,
    });
    expect(readKept("a")).toEqual({ placement: null, off: [] });
    expect(readKept("b")).toEqual({ placement: null, off: [] });
    expect(readKept("c")).toEqual({
      placement: { bpm: 96.5, offset: 0.25, drift: 0, standsOut: 0, byHand: false },
      off: ["x"],
    });
    expect(readKept("d")).toEqual({ placement: null, off: [] });
    store["guitauri.recordings"] = "no JSON at all";
    expect(readKept("a")).toEqual({ placement: null, off: [] });
  });
});

describe("the audio among files handed in", () => {
  test("is told by its name, and what else there is is left out", async () => {
    const files = [
      new File(["x"], "song.MP3"),
      new File(["x"], "score.gp"),
      new File(["x"], "notes.txt"),
      new File(["x"], "take.flac"),
    ];
    expect((await audioAmong(files)).map((one) => one.name)).toEqual(["song.MP3", "take.flac"]);
  });
});
