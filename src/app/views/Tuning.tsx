import { STANDARD_TUNING } from "../../dsp/tuner";
import { midiToName } from "../../dsp/notes";
import { inputError, startTuning, stopTuning, tunedStrings, tuning, tuningPhase } from "../engine";
import { say, t } from "../i18n";
import { hrefTo, tuningCents } from "../store";
import { InputChip } from "./InputChip";

/** How far the needle goes to each side, in cents. */
const REACH = 50;

/**
 * The guitar tuned string by string: every string is ticked off once it was
 * heard in tune, in whatever order they are tuned, and the one that sounds
 * shows how far it is from its pitch.
 */
export function Tuning() {
  const phase = tuningPhase.value;
  const going = phase === "tuning";
  const cents = tuningCents.value;
  const tuned = tunedStrings.value;
  const reading = going ? tuning.value : null;
  return (
    <div class="column">
      <header class="row">
        <div class="grow">
          <div class="small muted">
            <a class="muted" href={hrefTo("library")}>
              {t("nav.library")}
            </a>{" "}
            / {t("changes.crumb")}
          </div>
          <h1>{t("tuning.title")}</h1>
        </div>
        <InputChip />
      </header>
      {inputError.value !== null && <div class="message" role="alert">{say(inputError.value)}</div>}

      <section class="card stack" style={{ gap: "20px" }}>
        <p class="small muted">{t("tuning.how", { cents })}</p>
        <ul class="plain tuning-strings" aria-label={t("setup.tunerStrings")}>
          {STANDARD_TUNING.map((midi, string) => {
            const done = tuned[string] === true;
            const heard = reading?.string === string ? reading.cents : null;
            const near = heard !== null && Math.abs(heard) <= cents;
            return (
              <li key={string} id={`tuning-string-${string}`} class={`tuning-string ${done ? "done" : ""} ${heard !== null ? "heard" : ""}`}>
                <div class="row" style={{ gap: "10px" }}>
                  <div class={`badge ${done ? "done" : ""}`} aria-hidden="true">
                    {done ? "✓" : 6 - string}
                  </div>
                  <b class="num">{midiToName(midi)}</b>
                  <span class="small muted grow">
                    {done
                      ? t("tuning.inTune")
                      : heard === null
                        ? t("tuning.stringNumber", { number: 6 - string })
                        : near
                          ? t("tuning.hold")
                          : t(heard < 0 ? "tuning.flat" : "tuning.sharp", { cents: Math.abs(heard) })}
                  </span>
                </div>
                <div class="gauge" aria-hidden="true">
                  <div class="zone" style={{ left: `${50 - (cents / REACH) * 50}%`, width: `${(cents / REACH) * 100}%` }} />
                  {heard !== null && (
                    <div class={`hand ${near ? "near" : ""}`} style={{ left: `${50 + (Math.max(-REACH, Math.min(REACH, heard)) / REACH) * 50}%` }} />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <div class="row">
          <div class="grow" id="tuning-status" role="status" style={{ fontWeight: 700 }}>
            {phase === "finished"
              ? t("tuning.done")
              : t("tuning.count", { tuned: tuned.filter((one) => one).length, strings: STANDARD_TUNING.length })}
          </div>
          {going ? (
            <button type="button" id="tuning-stop" class="button" onClick={stopTuning}>
              {t("common.stop")}
            </button>
          ) : (
            <button type="button" id="tuning-start" class="button primary" onClick={() => void startTuning(cents)}>
              {t(phase === "idle" ? "common.start" : "practice.again")}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
