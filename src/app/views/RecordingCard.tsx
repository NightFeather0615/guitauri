import { useSignal } from "@preact/signals";
import { useRef } from "preact/hooks";
import {
  addRecording,
  auditioning,
  auditionRecording,
  findRecording,
  phase,
  recording,
  recordingBusy,
  recordingError,
  removeRecording,
  scoreTempo,
  setRecordingOffset,
  stopAudition,
  toggleStem,
} from "../engine";
import { say, t } from "../i18n";
import { AUDIO_ENDINGS, STEADY, SURE } from "../recording";
import { choice, choose } from "../store";

/** A number as it is said: with as many decimals as it needs, up to `digits`. */
const plain = (value: number, digits: number) => String(Number(value.toFixed(digits)));

/**
 * The recording that goes with the piece: adding its audio, which of its
 * stems are heard, and where the score lies in it.
 */
export function RecordingCard() {
  const input = useRef<HTMLInputElement>(null);
  const over = useSignal(false);
  const current = recording.value;
  const busy = recordingBusy.value;
  const error = recordingError.value;
  const set = choice.value;
  const held = busy !== null || phase.value === "countIn" || phase.value === "playing";
  const placed = current?.placement ?? null;
  const heard = current?.stems.some((stem) => stem.on) ?? false;

  const take = async (files: File[]) => {
    if (await addRecording(files)) {
      choose({ recording: true });
    }
  };
  const remove = () => {
    choose({ recording: false });
    void removeRecording();
  };

  return (
    <section
      class={`card stack recording ${over.value ? "over" : ""}`}
      aria-labelledby="recording-title"
      onDragOver={(event) => {
        if (event.dataTransfer?.types.includes("Files") === true && !held) {
          event.preventDefault();
          over.value = true;
        }
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
          over.value = false;
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        over.value = false;
        if (!held) {
          void take([...(event.dataTransfer?.files ?? [])]);
        }
      }}
    >
      <div class="row">
        <h2 id="recording-title">{t("recording.title")}</h2>
        {current !== null && (
          <button
            type="button"
            id="recording"
            class="button"
            aria-pressed={set.recording && placed !== null && heard}
            disabled={held || placed === null || !heard}
            onClick={() => choose({ recording: !set.recording })}
          >
            {t("recording.play")}
          </button>
        )}
        <span class="grow" />
        <button type="button" id="recording-add" class="button" disabled={held} onClick={() => input.current?.click()}>
          {t(current === null ? "recording.add" : "recording.addMore")}
        </button>
        {current !== null && (
          <button type="button" id="recording-remove" class="button" disabled={held} onClick={remove}>
            {t("library.remove")}
          </button>
        )}
        <input
          ref={input}
          id="recording-files"
          type="file"
          multiple
          hidden
          accept={["audio/*", ".zip", ...AUDIO_ENDINGS.map((ending) => `.${ending}`)].join(",")}
          onChange={(event) => {
            // The list empties with the field, so it is copied first.
            void take([...(event.currentTarget.files ?? [])]);
            event.currentTarget.value = "";
          }}
        />
      </div>

      {busy !== null && (
        <p id="recording-busy" role="status">
          {say(busy)}
        </p>
      )}
      {error !== null && (
        <div class="message" role="alert">
          {say(error)}
        </div>
      )}
      {current === null && busy === null && <p class="small muted">{t("recording.none")}</p>}

      {current !== null && (
        <>
          <div class="row" style={{ gap: "8px" }}>
            <span class="small muted">{t("recording.stems")}</span>
            {current.stems.map((stem) => (
              <button
                key={stem.id}
                type="button"
                class="button stem"
                aria-pressed={stem.on}
                disabled={held}
                onClick={() => toggleStem(stem.id)}
              >
                {stem.name}
              </button>
            ))}
          </div>
          <div class="row">
            <label class="field" title={t("recording.firstBarHint")}>
              {t("recording.firstBar")}
              <input
                id="recording-offset"
                type="number"
                step="0.005"
                style={{ width: "104px" }}
                value={placed === null ? "" : plain(placed.offset, 3)}
                disabled={held}
                onChange={(event) => {
                  if (event.currentTarget.value !== "") {
                    setRecordingOffset(Number(event.currentTarget.value));
                  }
                }}
              />
            </label>
            <button
              type="button"
              id="recording-audition"
              class="button"
              title={t("recording.auditionHint")}
              aria-pressed={auditioning.value}
              disabled={held || placed === null || !heard}
              onClick={() => (auditioning.value ? stopAudition() : void auditionRecording(set.from))}
            >
              {t(auditioning.value ? "common.stop" : "recording.audition")}
            </button>
            <button type="button" id="recording-find" class="button" disabled={held} onClick={() => void findRecording()}>
              {t("recording.findAgain")}
            </button>
          </div>
          {placed !== null && (
            <ul id="recording-notes" class="plain stack small muted" style={{ gap: "4px" }}>
              <li>
                {Math.abs(placed.bpm - scoreTempo()) < 0.005
                  ? t("recording.tempo", { bpm: plain(placed.bpm, 2) })
                  : t("recording.tempoDiffers", { bpm: plain(placed.bpm, 2), score: plain(scoreTempo(), 2) })}{" "}
                {t("recording.fullSpeed")}
              </li>
              {placed.byHand && <li>{t("recording.byHand")}</li>}
              {!placed.byHand && placed.standsOut < SURE && <li class="warn">{t("recording.unsure")}</li>}
              {placed.drift > STEADY && (
                <li class="warn">{t("recording.unsteady", { ms: Math.round(placed.drift * 1000) })}</li>
              )}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
