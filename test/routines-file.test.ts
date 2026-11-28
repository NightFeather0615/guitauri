/**
 * Checks a file of routines the way the app reads it, and fails when the app
 * would leave out, cut or put right anything the file states. For writing
 * such a file by hand or by a program.
 *
 *     ROUTINES=<path> pnpm vitest run test/routines-file.test.ts --silent=false
 *
 * It prints every routine with its items and goals. Without `ROUTINES` it
 * does nothing.
 */
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { readPack } from "../src/app/pack";

const path = process.env.ROUTINES;

/**
 * What a file states, as reading is meant to change it and no further: ids
 * are made anew, nothing comes ticked off, and an address is written out in
 * full.
 */
function stated(value: unknown, key = ""): unknown {
  if (Array.isArray(value)) {
    return value.map((one) => stated(one));
  }
  if (typeof value === "object" && value !== null) {
    const fields = Object.entries(value).filter(([name]) => name !== "id" && name !== "met");
    return Object.fromEntries(fields.map(([name, one]) => [name, stated(one, name)]));
  }
  if (key === "url" && typeof value === "string" && URL.canParse(value)) {
    return new URL(value).href;
  }
  return value;
}

test.skipIf(path === undefined)("the file is read as it stands", () => {
  const text = readFileSync(path ?? "", "utf8");
  const read = readPack(text);
  if ("error" in read) {
    throw new Error(`The app does not read the file: ${read.error}`);
  }
  for (const routine of read.routines) {
    const minutes = routine.items.reduce((sum, item) => sum + item.minutes, 0);
    console.log(
      `${routine.course === "" ? "" : `${routine.course} / `}${routine.name}: ` +
        `${routine.items.length} items, ${minutes} min, ${routine.goals.length} goals, ` +
        `${routine.references.length} references`,
    );
    for (const item of routine.items) {
      const what =
        item.kind === "piece" ? item.piece : item.kind === "changes" ? item.chords.join(" - ") : item.title;
      console.log(`  ${item.minutes} min  ${item.kind}  ${what}`);
    }
    for (const goal of routine.goals) {
      console.log(
        goal.kind === "changes"
          ? `  goal  ${goal.chords.join(" - ")} at ${goal.perMinute} a minute`
          : goal.kind === "speed"
            ? `  goal  ${goal.piece || goal.pieceName} at ${goal.speed}%`
            : `  goal  ${goal.label}`,
      );
    }
  }
  const written = stated(JSON.parse(text)) as { course?: string; routines: unknown[] };
  expect(read.routines).toMatchObject(written.routines);
});
