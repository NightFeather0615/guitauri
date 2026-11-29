import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { midiToName } from "../../dsp/notes";
import { STANDARD_TUNING } from "../../dsp/tuner";
import type { VerifierOptions } from "../../dsp/verifier";
import { CLICK_SOUNDS, clickSound } from "../../metronome";
import { type AvailableUpdate, appVersion, findUpdate, isApp, isDesktopApp, RELEASES } from "../../update";
import {
  calibrate,
  calibrationNote,
  calibrationRunning,
  channel,
  chooseDevice,
  clipped,
  devices,
  inputError,
  inputLabel,
  latencyEstimate,
  levelDb,
  listen,
  listening,
  lockTuner,
  metronomeBeat,
  metronomeRunning,
  metronomeTick,
  noiseFloorDb,
  phase,
  settings,
  startMetronome,
  stopListening,
  stopMetronome,
  tunerLock,
  tuning,
  updateSettings,
} from "../engine";
import { type Language, LOCALES, type Message, type MessageKey, say, t } from "../i18n";
import { judgingFor, type Strictness } from "../settings";
import { OutsideLink } from "./items";

/** What went wrong, in the words of whatever failed. */
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Within this many cents a string counts as in tune. */
const IN_TUNE_CENTS = 5;

function InputCard() {
  const level = levelDb.value;
  const share = level === null ? 0 : Math.max(0, Math.min(1, (level + 70) / 70));
  const floor = noiseFloorDb.value;
  const gate = judgingFor(settings.value.strictness, settings.value.overrides).options.gateDb;
  const heard = channel.value;
  return (
    <section class="card stack" aria-labelledby="input-title">
      <h2 id="input-title">{t("setup.input")}</h2>
      <label class="field vertical">
        {t("setup.inputFrom")}
        <select id="device" value={settings.value.deviceId} onChange={(event) => void chooseDevice(event.currentTarget.value)}>
          <option value="">{t("setup.systemDefault")}</option>
          {devices.value.map((device, i) => (
            <option key={device.deviceId} value={device.deviceId}>
              {device.label || t("setup.inputNumber", { number: i + 1 })}
            </option>
          ))}
        </select>
      </label>
      <div class="row">
        <button type="button" id="listen" class={`button ${listening.value ? "" : "primary"}`} onClick={() => void (listening.value ? stopListening() : listen())}>
          {t(listening.value ? "setup.stopListening" : "input.listen")}
        </button>
        {listening.value && (
          <span id="status" class="small muted">
            {inputLabel.value || t("input.microphone")}
            {heard !== null && heard.channels > 1
              ? ` · ${t("setup.channel", { channel: heard.channel + 1, channels: heard.channels })}`
              : ""}
          </span>
        )}
      </div>
      {inputError.value !== null && <div class="message" role="alert">{say(inputError.value)}</div>}
      <div>
        <div class="row spread small muted">
          <span>{t("setup.level")}</span>
          <span class="num">{level === null ? "—" : `${level} dBFS`}</span>
        </div>
        <div class="meter tall" style={{ marginTop: "6px" }} role="img" aria-label={t("input.level", { level: level ?? "—" })}>
          <div class="zone" style={{ left: "55%", right: "8%" }} />
          <div class={`level ${clipped.value ? "clipped" : ""}`} style={{ width: `${(share * 100).toFixed(0)}%` }} />
        </div>
        <div class="row spread small muted" style={{ marginTop: "4px" }}>
          <span>{t("setup.tooQuiet")}</span>
          <span>{t("setup.justRight")}</span>
          <span>{t("setup.overload")}</span>
        </div>
      </div>
      <div class="small">
        {clipped.value ? <span class="bad">{t("setup.overloaded")}</span> : t("setup.levelHint")}{" "}
        {floor !== null && (
          <span class={floor > gate - 6 ? "warn" : "muted"}>
            {t(floor > gate - 6 ? "setup.noiseLoud" : "setup.noiseOk", { floor })}
          </span>
        )}
      </div>
    </section>
  );
}

function TunerCard() {
  const reading = tuning.value;
  const locked = tunerLock.value;
  const inTune = reading !== null && Math.abs(reading.cents) <= IN_TUNE_CENTS;
  const name = (string: number) => t("setup.string", { number: STANDARD_TUNING.length - string });
  return (
    <section class="card stack" aria-labelledby="tuner-title">
      <h2 id="tuner-title">{t("setup.tuner")}</h2>
      <div id="tuner-strings" class="strings" role="group" aria-label={t("setup.tunerStrings")}>
        <button type="button" aria-pressed={locked === null} onClick={() => lockTuner(null)}>
          <b>{t("setup.auto")}</b>
        </button>
        {STANDARD_TUNING.map((midi, string) => (
          <button
            key={string}
            type="button"
            aria-pressed={locked === string}
            class={locked === null && reading?.string === string ? "heard" : ""}
            onClick={() => lockTuner(string)}
          >
            <b>{midiToName(midi)}</b>
            {name(string)}
          </button>
        ))}
      </div>
      <div class="needle-scale" role="img" aria-label={
          reading === null
            ? t("setup.tunerSilent")
            : t("setup.tunerLabel", { string: name(reading.string), cents: reading.cents })
        }
      >
        <div class="zone" />
        <div class="centre" />
        {reading !== null && (
          <div
            id="tuner-needle"
            class={`needle ${inTune ? "in-tune" : ""}`}
            style={{ left: `${50 + Math.max(-50, Math.min(50, reading.cents))}%` }}
          />
        )}
      </div>
      <div id="tuner-text" role="status">
        {!listening.value ? (
          <span class="muted">{t("setup.tunerListenFirst")}</span>
        ) : reading === null ? (
          <span class="muted">{t("setup.tunerHint")}</span>
        ) : (
          <div class="row" style={{ alignItems: "baseline" }}>
            <span class="figure">{midiToName(STANDARD_TUNING[reading.string])}</span>
            <span class={inTune ? "good" : "warn"} style={{ fontSize: "16px", fontWeight: 500 }}>
              {t(inTune ? "setup.inTune" : reading.cents < 0 ? "setup.flat" : "setup.sharp", {
                string: name(reading.string),
                cents: Math.abs(reading.cents),
              })}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}

function LatencyCard() {
  const headphones = useSignal(true);
  const busy = calibrationRunning.value || phase.value === "countIn" || phase.value === "playing";
  const stored = settings.value.latencyMs;
  return (
    <section class="card stack" aria-labelledby="latency-title">
      <h2 id="latency-title">{t("setup.latency")}</h2>
      <p class="small">{t("setup.latencyIntro")}</p>
      <div class="segmented" role="group" aria-label={t("setup.howHeard")}>
        <button type="button" aria-pressed={!headphones.value} onClick={() => { headphones.value = false; }}>
          {t("setup.speakers")}
        </button>
        <button type="button" aria-pressed={headphones.value} onClick={() => { headphones.value = true; }}>
          {t("setup.headphones")}
        </button>
      </div>
      <p class="small muted">
        {t(headphones.value ? "setup.headphonesHint" : "setup.speakersHint")}
      </p>
      <div class="row">
        <button type="button" id="calibrate" class="button primary large" disabled={busy} onClick={() => void calibrate()}>
          {t("setup.calibrate")}
        </button>
        <label class="field">
          {t("setup.latencyMs")}
          <input
            id="latency"
            type="number"
            min="-100"
            max="1000"
            placeholder={String(latencyEstimate.value)}
            value={stored ?? ""}
            onChange={(event) => {
              const typed = event.currentTarget.value.trim();
              updateSettings({ latencyMs: typed === "" || !Number.isFinite(Number(typed)) ? null : Number(typed) });
            }}
          />
        </label>
      </div>
      <div id="calibrate-text" class="small" role="status">
        {calibrationNote.value !== null
          ? say(calibrationNote.value)
          : stored === null
            ? t("setup.notCalibrated", { latency: latencyEstimate.value })
            : ""}
      </div>
    </section>
  );
}

/** The thresholds that are numbers, which a slider can set. */
type NumericOption = {
  [K in keyof VerifierOptions]: VerifierOptions[K] extends number ? K : never;
}[keyof VerifierOptions];

interface Slider {
  key: NumericOption;
  min: number;
  max: number;
  step: number;
}

const SLIDERS: Slider[] = [
  { key: "toleranceCents", min: 10, max: 100, step: 5 },
  { key: "minClarity", min: 0.5, max: 0.98, step: 0.01 },
  { key: "minOddShare", min: 0, max: 0.5, step: 0.01 },
  { key: "chordMinEvidence", min: 0.02, max: 0.5, step: 0.01 },
  { key: "chordMaxUnexplained", min: 0.05, max: 0.6, step: 0.01 },
  { key: "chordMaxForeign", min: 0.02, max: 0.5, step: 0.01 },
  { key: "noteMinRise", min: 1, max: 3, step: 0.05 },
  { key: "harmonicMinProminence", min: 2, max: 20, step: 0.5 },
  { key: "settle", min: 0.05, max: 0.3, step: 0.01 },
  { key: "stableFrames", min: 1, max: 10, step: 1 },
  { key: "gateDb", min: -70, max: -20, step: 1 },
];

/** Where the source of the app is, with its licences. */
const SOURCE = "https://github.com/NightFeather0615/guitauri";

const STRICTNESS: Strictness[] = ["game", "loose", "standard", "strict"];

function JudgingCard() {
  const current = settings.value;
  const judging = judgingFor(current.strictness, current.overrides);
  const changed = Object.keys(current.overrides).length;
  return (
    <section class="card stack" aria-labelledby="strict-title">
      <h2 id="strict-title">{t("setup.strictness")}</h2>
      <div class="segmented" role="group" aria-label={t("setup.strictnessLevel")}>
        {STRICTNESS.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={current.strictness === option}
            onClick={() => updateSettings({ strictness: option })}
          >
            {t(`strictness.${option}`)}
          </button>
        ))}
      </div>
      <ul class="plain stack small" style={{ gap: "8px" }}>
        <li class="row spread">
          <span>{t("setup.beatTolerance")}</span>
          <span class="num">{t("setup.plusMinusMs", { ms: Math.round(judging.tolerance * 1000) })}</span>
        </li>
        <li class="row spread">
          <span>{t("setup.pitchTolerance")}</span>
          <span class="num">{t("setup.plusMinusCents", { cents: judging.options.toleranceCents })}</span>
        </li>
        <li class="row spread">
          <span>{t("setup.extraBass")}</span>
          <span>{t("setup.notWrong")}</span>
        </li>
        <li class="row spread">
          <span>{t("setup.silentStrings")}</span>
          <span id="silent-strings">{t(judging.options.lenientChords ? "setup.notWrong" : "setup.wrong")}</span>
        </li>
      </ul>
      <details>
        <summary style={{ cursor: "pointer", color: "var(--focus)" }}>
          {changed > 0 ? t("setup.advancedChanged", { count: changed }) : t("setup.advanced")}
        </summary>
        <div id="settings" class="sliders">
          {SLIDERS.map((slider) => (
            <label key={slider.key}>
              <span>{t(`threshold.${slider.key}` as MessageKey)}</span>
              <span class="num">{judging.options[slider.key]}</span>
              <input
                type="range"
                min={slider.min}
                max={slider.max}
                step={slider.step}
                value={judging.options[slider.key]}
                onInput={(event) =>
                  updateSettings({ overrides: { ...current.overrides, [slider.key]: Number(event.currentTarget.value) } })
                }
              />
            </label>
          ))}
        </div>
        {changed > 0 && (
          <button type="button" class="button" style={{ marginTop: "12px" }} onClick={() => updateSettings({ overrides: {} })}>
            {t("setup.resetTo", { strictness: t(`strictness.${current.strictness}`) })}
          </button>
        )}
      </details>
    </section>
  );
}

function MetronomeCard() {
  const bpm = useSignal(80);
  const beats = useSignal(4);
  const running = metronomeRunning.value;
  const restart = () => {
    if (metronomeRunning.peek()) {
      startMetronome(bpm.value, beats.value);
    }
  };
  return (
    <section class="card stack" aria-labelledby="metronome-title">
      <h2 id="metronome-title">{t("setup.metronome")}</h2>
      <div class="row">
        <label class="field">
          {t("setup.bpm")}
          <input
            id="metro-bpm"
            type="number"
            min="30"
            max="300"
            value={bpm.value}
            onChange={(event) => {
              bpm.value = Math.max(30, Math.min(300, Number(event.currentTarget.value) || 80));
              restart();
            }}
          />
        </label>
        <label class="field">
          {t("setup.beatsPerBar")}
          <input
            id="metro-beats"
            type="number"
            min="1"
            max="12"
            value={beats.value}
            onChange={(event) => {
              beats.value = Math.max(1, Math.min(12, Math.round(Number(event.currentTarget.value)) || 4));
              restart();
            }}
          />
        </label>
      </div>
      <label class="field">
        {t("setup.clickSound")}
        <select
          id="click-sound"
          value={clickSound(settings.value.clickSound).id}
          onChange={(event) => updateSettings({ clickSound: event.currentTarget.value })}
        >
          {CLICK_SOUNDS.map((sound) => (
            <option key={sound.id} value={sound.id}>
              {t(`click.${sound.id}` as MessageKey)}
            </option>
          ))}
        </select>
      </label>
      <p id="click-note" class="small muted">
        {t(clickSound(settings.value.clickSound).unheard ? "setup.clickUnheard" : "setup.clickHeard")}
      </p>
      <div class="row">
        <button type="button" id="metro-toggle" class={`button ${running ? "" : "primary"}`} onClick={() => (running ? stopMetronome() : startMetronome(bpm.value, beats.value))}>
          {t(running ? "common.stop" : "common.start")}
        </button>
        <div class={`lamp ${metronomeTick.value ? "on" : ""}`} aria-hidden="true" />
        <span id="metro-beat" class="num">
          {metronomeBeat.value >= 0 ? `${(metronomeBeat.value % beats.value) + 1} / ${beats.value}` : ""}
        </span>
      </div>
    </section>
  );
}

function AboutCard() {
  const version = useSignal("");
  const update = useSignal<AvailableUpdate | null>(null);
  const text = useSignal<Message | null>(null);
  const busy = useSignal(false);

  const look = async (asked: boolean) => {
    busy.value = true;
    if (asked) {
      text.value = { key: "update.checking" };
    }
    try {
      update.value = await findUpdate();
      text.value = update.value === null && asked ? { key: "update.latest" } : null;
    } catch (error) {
      // Being offline is no news unless it was asked for.
      text.value = asked ? { key: "update.checkFailed", params: { reason: reasonOf(error) } } : null;
    }
    busy.value = false;
  };

  const install = async (found: AvailableUpdate) => {
    busy.value = true;
    try {
      await found.install((share) => {
        text.value =
          share === null
            ? { key: "update.downloading" }
            : { key: "update.downloadingShare", params: { percent: Math.round(share * 100) } };
      });
    } catch (error) {
      text.value = { key: "update.failed", params: { reason: reasonOf(error) } };
      busy.value = false;
    }
  };

  useEffect(() => {
    if (isApp()) {
      void appVersion().then((value) => {
        version.value = value;
      });
    }
    if (isDesktopApp()) {
      void look(false);
    }
  }, []);

  const goal = settings.value.dailyGoalMinutes;
  return (
    <section class="card stack" aria-labelledby="about-title">
      <h2 id="about-title">{t("setup.other")}</h2>
      <label class="field">
        {t("setup.language")}
        <select
          id="language"
          value={settings.value.language}
          onChange={(event) => updateSettings({ language: event.currentTarget.value as Language })}
        >
          <option value="auto">{t("setup.languageAuto")}</option>
          {LOCALES.map((one) => (
            <option key={one.locale} value={one.locale} lang={one.locale}>
              {one.name}
            </option>
          ))}
        </select>
      </label>
      <label class="field">
        {t("setup.dailyGoal")}
        <input
          type="number"
          min="5"
          max="240"
          step="5"
          value={goal}
          onChange={(event) => updateSettings({ dailyGoalMinutes: Math.max(5, Math.min(240, Number(event.currentTarget.value) || 20)) })}
        />
      </label>
      {isDesktopApp() ? (
        <div class="row">
          <span>
            Guitauri <span id="version" class="num">v{version.value}</span>
          </span>
          <button
            type="button"
            id="update"
            class={`button ${update.value === null ? "" : "primary"}`}
            disabled={busy.value}
            onClick={() => void (update.value === null ? look(true) : install(update.value))}
          >
            {update.value === null ? t("update.check") : t("update.install", { version: update.value.version })}
          </button>
          <span id="update-text" class="small muted" role="status">
            {text.value === null ? "" : say(text.value)}
          </span>
        </div>
      ) : isApp() ? (
        <p class="small muted">
          Guitauri <span id="version" class="num">v{version.value}</span>. {t("update.byHand")}{" "}
          <OutsideLink href={RELEASES}>{t("update.releases")}</OutsideLink>
        </p>
      ) : (
        <p class="small muted">{t("update.browser")}</p>
      )}
      <p id="licence" class="small muted">
        {t("setup.licence")}{" "}
        <OutsideLink href={SOURCE}>{t("setup.source")}</OutsideLink>
      </p>
    </section>
  );
}

export function Setup() {
  return (
    <div class="column" style={{ gap: "24px" }}>
      <header>
        <h1>{t("setup.title")}</h1>
        <p class="muted" style={{ marginTop: "4px" }}>
          {t("setup.intro")}
        </p>
      </header>
      <div class="cards">
        <InputCard />
        <TunerCard />
      </div>
      <div class="cards">
        <LatencyCard />
        <JudgingCard />
      </div>
      <div class="cards">
        <MetronomeCard />
        <AboutCard />
      </div>
    </div>
  );
}
