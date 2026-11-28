/** What the screens share that show chords to play in turn. */
import { useSignal } from "@preact/signals";
import {
  barsText,
  type ChordCheck,
  fingeringText,
  MAX_PROGRESSION_ID,
  type Progression,
  progressionId,
  readBars,
} from "../../exercises";
import { t } from "../i18n";
import { ChordDiagram } from "./ChordDiagram";

/**
 * A field to write a progression into, bar by bar. What is written is
 * handed on once it reads as one; until then the field says what is wrong
 * and nothing changes.
 */
export function BarsField({
  id,
  progression,
  onChange,
}: {
  id: string;
  progression: Progression | undefined;
  onChange: (next: Progression) => void;
}) {
  const wrong = useSignal(false);
  return (
    <label class="field vertical grow" style={{ flexBasis: "280px" }}>
      {t("progression.bars")}
      <input
        id={id}
        type="text"
        spellcheck={false}
        autocomplete="off"
        placeholder="G7*4, C7*2, G7*2, D7, C7, G7, D7"
        value={progression === undefined ? "" : barsText(progression, ", ")}
        aria-invalid={wrong.value}
        aria-describedby={`${id}-note`}
        onChange={(event) => {
          const read = readBars(event.currentTarget.value);
          wrong.value = read === undefined || progressionId(read).length > MAX_PROGRESSION_ID;
          if (read !== undefined && !wrong.value) {
            onChange(read);
          }
        }}
      />
      <span id={`${id}-note`} class={`small ${wrong.value ? "bad" : "muted"}`} role={wrong.value ? "alert" : undefined}>
        {t(wrong.value ? "progression.wrong" : "progression.how")}
      </span>
    </label>
  );
}

/** The chords of a progression, each once, in the order they first come. */
function chordsOf(progression: Progression): ChordCheck[] {
  const seen = new Map<string, ChordCheck>();
  for (const one of progression.bars.flat()) {
    const key = `${one.chord.name}:${fingeringText(one.frets)}`;
    if (!seen.has(key)) {
      seen.set(key, one);
    }
  }
  return [...seen.values()];
}

/** How the chords of a progression are fingered, and what to do with them. */
export function ProgressionCard({ progression }: { progression: Progression }) {
  return (
    <section class="card stack progression" aria-label={t("progression.title")}>
      <p>{t("progression.play")}</p>
      <ul class="plain row" style={{ gap: "20px" }}>
        {chordsOf(progression).map((one) => (
          <li key={`${one.chord.name}:${fingeringText(one.frets)}`} class="stack" style={{ gap: "4px", alignItems: "center" }}>
            <b class="num">{one.chord.name}</b>
            <ChordDiagram chord={{ ...one.chord, frets: one.frets }} />
          </li>
        ))}
      </ul>
    </section>
  );
}
