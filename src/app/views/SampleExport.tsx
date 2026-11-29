import { useSignal } from "@preact/signals";
import { t } from "../i18n";

/** Lets the player say what was judged wrongly and export the recording. */
export function SampleExport({ onExport }: { onExport: (note: string) => void }) {
  const note = useSignal("");
  return (
    <div class="row sample-export">
      <label class="field grow">
        {t("practice.misjudged")}
        <input
          id="note"
          class="wide"
          type="text"
          placeholder={t("practice.notePlaceholder")}
          value={note.value}
          onInput={(event) => {
            note.value = event.currentTarget.value;
          }}
        />
      </label>
      <button type="button" id="export" class="button" onClick={() => onExport(note.value)}>
        {t("practice.export")}
      </button>
    </div>
  );
}
