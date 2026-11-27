import { clipped, inputLabel, levelDb, listen, listening } from "../engine";
import { t } from "../i18n";
import { hrefTo } from "../store";

/** The input at a glance: its name and level, or a button to begin listening. */
export function InputChip() {
  const level = levelDb.value;
  if (!listening.value) {
    return (
      <button type="button" class="chip" onClick={() => void listen()}>
        <span class="dot" />
        {t("input.listen")}
      </button>
    );
  }
  const share = level === null ? 0 : Math.max(0, Math.min(1, (level + 70) / 70));
  return (
    <a class="chip" href={hrefTo("setup")} id="input-chip">
      <span class={`dot ${clipped.value ? "alert" : "on"}`} />
      <span>{clipped.value ? t("input.overload") : inputLabel.value || t("input.microphone")}</span>
      <div class="meter" style={{ width: "96px" }} role="img" aria-label={t("input.level", { level: level ?? "—" })}>
        <div style={{ width: `${(share * 100).toFixed(0)}%` }} />
      </div>
      <span class="num muted">{level === null ? "—" : `${level} dB`}</span>
    </a>
  );
}
