import { useSignal } from "@preact/signals";
import { useRef } from "preact/hooks";
import { type Message, say, t } from "../i18n";
import { MAX_PACK_SIZE, readPack } from "../pack";
import { type Brought, coursesAgain, MAX_ROUTINES } from "../routine";
import { importRoutines, routines } from "../store";

/**
 * Takes in a file of routines: a button to choose the file, and under it
 * what came of it. A file that brings a course which is there already asks
 * first whether to bring that course up to date or to keep both.
 */
export function Importer({ id, label, primary = false }: { id: string; label: string; primary?: boolean }) {
  const picker = useRef<HTMLInputElement>(null);
  /** What came of taking a file in, and whether it went wrong. */
  const notice = useSignal<{ message: Message; failed: boolean } | null>(null);
  /** What a file brought that waits for the player to say what to do with it. */
  const waiting = useSignal<Brought | null>(null);
  const take = (brought: Brought, update: boolean) => {
    waiting.value = null;
    if (!importRoutines(brought, update)) {
      notice.value = { message: { key: "pack.full", params: { count: MAX_ROUTINES } }, failed: true };
      return;
    }
    const names = (brought.courses.length > 0 ? brought.courses : brought.routines)
      .map((one) => (one.name === "" ? t("routine.unnamed") : one.name))
      .join(", ");
    notice.value = { message: { key: update ? "pack.updated" : "pack.imported", params: { names } }, failed: false };
  };
  const read = async (file: File | undefined) => {
    if (file === undefined) {
      return;
    }
    notice.value = null;
    waiting.value = null;
    // The size is looked at before the file is, so that a huge one is never read.
    const brought = file.size > MAX_PACK_SIZE ? { error: "tooLarge" as const } : readPack(await file.text());
    if ("error" in brought) {
      notice.value = { message: { key: `pack.${brought.error}` }, failed: true };
    } else if (coursesAgain(routines.value, brought).length > 0) {
      waiting.value = brought;
    } else {
      take(brought, false);
    }
  };
  const again = waiting.value === null ? [] : coursesAgain(routines.value, waiting.value);
  return (
    <>
      <button type="button" class={`button ${primary ? "primary" : ""}`} onClick={() => picker.current?.click()}>
        {label}
      </button>
      <input
        ref={picker}
        id={id}
        type="file"
        hidden
        accept=".json,application/json"
        onChange={(event) => {
          void read(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
      />
      {waiting.value !== null && (
        <div id={`${id}-again`} class="card stack again" role="alertdialog" aria-label={label}>
          <p>{t("pack.again", { names: again.map((course) => course.name).join(", ") })}</p>
          <div class="row">
            <button type="button" id={`${id}-update`} class="button primary" onClick={() => waiting.value && take(waiting.value, true)}>
              {t("pack.update")}
            </button>
            <button type="button" id={`${id}-both`} class="button" onClick={() => waiting.value && take(waiting.value, false)}>
              {t("pack.keepBoth")}
            </button>
            <button
              type="button"
              class="button"
              onClick={() => {
                waiting.value = null;
              }}
            >
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}
      {notice.value !== null && (
        <div
          id={`${id}-notice`}
          class={`notice ${notice.value.failed ? "message" : "small good"}`}
          role={notice.value.failed ? "alert" : "status"}
        >
          {say(notice.value.message)}
        </div>
      )}
    </>
  );
}
