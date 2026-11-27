import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { midiToName } from "../../dsp/notes";
import { STANDARD_TUNING } from "../../dsp/tuner";
import type { VerifierOptions } from "../../dsp/verifier";
import { type AvailableUpdate, appVersion, findUpdate, isDesktopApp } from "../../update";
import {
  calibrate,
  calibrationRunning,
  calibrationText,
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
import { judgingFor, type Strictness } from "../settings";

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
      <h2 id="input-title">輸入裝置</h2>
      <label class="field vertical">
        吉他從哪裡進來
        <select id="device" value={settings.value.deviceId} onChange={(event) => void chooseDevice(event.currentTarget.value)}>
          <option value="">系統預設</option>
          {devices.value.map((device, i) => (
            <option key={device.deviceId} value={device.deviceId}>
              {device.label || `輸入 ${i + 1}`}
            </option>
          ))}
        </select>
      </label>
      <div class="row">
        <button type="button" id="listen" class={`button ${listening.value ? "" : "primary"}`} onClick={() => void (listening.value ? stopListening() : listen())}>
          {listening.value ? "停止聆聽" : "開始聆聽"}
        </button>
        {listening.value && (
          <span id="status" class="small muted">
            {inputLabel.value}
            {heard !== null && heard.channels > 1 ? ` · 聲道 ${heard.channel + 1}/${heard.channels}` : ""}
          </span>
        )}
      </div>
      {inputError.value !== "" && <div class="message" role="alert">{inputError.value}</div>}
      <div>
        <div class="row spread small muted">
          <span>音量</span>
          <span class="num">{level === null ? "—" : `${level} dBFS`}</span>
        </div>
        <div class="meter tall" style={{ marginTop: "6px" }} role="img" aria-label={`輸入音量 ${level ?? "—"} dBFS`}>
          <div class="zone" style={{ left: "55%", right: "8%" }} />
          <div class={`level ${clipped.value ? "clipped" : ""}`} style={{ width: `${(share * 100).toFixed(0)}%` }} />
        </div>
        <div class="row spread small muted" style={{ marginTop: "4px" }}>
          <span>太小聲</span>
          <span>剛好</span>
          <span>過載</span>
        </div>
      </div>
      <div class="small">
        {clipped.value ? (
          <span class="bad">過載了，請把輸入增益調低。</span>
        ) : (
          "用力刷一次和弦，音量停在「剛好」的範圍就可以。"
        )}{" "}
        {floor !== null && (
          <span class={floor > gate - 6 ? "warn" : "muted"}>
            環境底噪 {floor} dBFS{floor > gate - 6 ? "，太吵了，環境聲音可能被當成琴聲。" : "，夠安靜。"}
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
  const name = (string: number) => `${STANDARD_TUNING.length - string} 弦`;
  return (
    <section class="card stack" aria-labelledby="tuner-title">
      <h2 id="tuner-title">調音器</h2>
      <div id="tuner-strings" class="strings" role="group" aria-label="要調的弦">
        <button type="button" aria-pressed={locked === null} onClick={() => lockTuner(null)}>
          <b>自動</b>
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
      <div class="needle-scale" role="img" aria-label={reading === null ? "沒有聲音" : `${name(reading.string)} 偏差 ${reading.cents} 音分`}>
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
          <span class="muted">先按「開始聆聽」。</span>
        ) : reading === null ? (
          <span class="muted">一次只彈一條空弦，其他弦先按住不要響。</span>
        ) : (
          <div class="row" style={{ alignItems: "baseline" }}>
            <span class="figure">{midiToName(STANDARD_TUNING[reading.string])}</span>
            <span class={inTune ? "good" : "warn"} style={{ fontSize: "16px", fontWeight: 500 }}>
              {name(reading.string)}：
              {inTune ? "準了" : reading.cents < 0 ? `偏低 ${-reading.cents} 音分，轉緊` : `偏高 ${reading.cents} 音分，放鬆`}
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
      <h2 id="latency-title">延遲校正</h2>
      <p class="small">
        節拍模式要知道聲音從電腦到你耳朵、再從吉他回到電腦花了多久。沒校正時，準時的音可能被判成偏晚。換了耳機或喇叭要重新校正。
      </p>
      <div class="segmented" role="group" aria-label="你怎麼聽節拍器">
        <button type="button" aria-pressed={!headphones.value} onClick={() => { headphones.value = false; }}>
          喇叭
        </button>
        <button type="button" aria-pressed={headphones.value} onClick={() => { headphones.value = true; }}>
          耳機
        </button>
      </div>
      <p class="small muted">
        {headphones.value
          ? "戴著耳機，跟著八聲嗶聲各撥一次同一條弦。量到的數值會包含你自己的習慣。"
          : "保持安靜，讓麥克風聽到喇叭播出的八聲嗶聲。"}
      </p>
      <div class="row">
        <button type="button" id="calibrate" class="button primary large" disabled={busy} onClick={() => void calibrate()}>
          開始校正
        </button>
        <label class="field">
          延遲（毫秒）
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
        {calibrationText.value !== ""
          ? calibrationText.value
          : stored === null
            ? `還沒校正，目前用估計值 ${latencyEstimate.value} 毫秒。`
            : ""}
      </div>
    </section>
  );
}

interface Slider {
  key: keyof VerifierOptions;
  label: string;
  min: number;
  max: number;
  step: number;
}

const SLIDERS: Slider[] = [
  { key: "toleranceCents", label: "單音：容許偏差（音分）", min: 10, max: 100, step: 5 },
  { key: "minClarity", label: "單音：最低清晰度", min: 0.5, max: 0.98, step: 0.01 },
  { key: "minOddShare", label: "單音：最低奇次泛音比例", min: 0, max: 0.5, step: 0.01 },
  { key: "chordMinEvidence", label: "頻譜判定：各音最低強度", min: 0.02, max: 0.5, step: 0.01 },
  { key: "chordMaxUnexplained", label: "和弦：非預期能量上限", min: 0.05, max: 0.6, step: 0.01 },
  { key: "chordMaxForeign", label: "和弦：單一非預期音的強度上限", min: 0.02, max: 0.5, step: 0.01 },
  { key: "noteMinRise", label: "單音：基頻上升倍數", min: 1, max: 3, step: 0.05 },
  { key: "harmonicMinProminence", label: "單音：泛音高出雜訊的倍數", min: 2, max: 20, step: 0.5 },
  { key: "settle", label: "頻譜判定：起音後等待（秒）", min: 0.05, max: 0.3, step: 0.01 },
  { key: "stableFrames", label: "連續符合的幀數", min: 1, max: 10, step: 1 },
  { key: "gateDb", label: "音量門檻（dBFS）", min: -70, max: -20, step: 1 },
];

const STRICTNESS: { value: Strictness; label: string }[] = [
  { value: "loose", label: "寬鬆" },
  { value: "standard", label: "標準" },
  { value: "strict", label: "嚴格" },
];

function JudgingCard() {
  const current = settings.value;
  const judging = judgingFor(current.strictness, current.overrides);
  const changed = Object.keys(current.overrides).length;
  return (
    <section class="card stack" aria-labelledby="strict-title">
      <h2 id="strict-title">判定的嚴格程度</h2>
      <div class="segmented" role="group" aria-label="嚴格程度">
        {STRICTNESS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={current.strictness === option.value}
            onClick={() => updateSettings({ strictness: option.value })}
          >
            {option.label}
          </button>
        ))}
      </div>
      <ul class="plain stack small" style={{ gap: "8px" }}>
        <li class="row spread">
          <span>節拍的容許誤差</span>
          <span class="num">±{Math.round(judging.tolerance * 1000)} 毫秒</span>
        </li>
        <li class="row spread">
          <span>單音的容許音高偏差</span>
          <span class="num">±{judging.options.toleranceCents} 音分</span>
        </li>
        <li class="row spread">
          <span>多刷到和弦內的低音弦</span>
          <span>不算錯</span>
        </li>
      </ul>
      <details>
        <summary style={{ cursor: "pointer", color: "var(--focus)" }}>
          進階：逐項調整判定門檻{changed > 0 ? `（已改 ${changed} 項）` : ""}
        </summary>
        <div id="settings" class="sliders">
          {SLIDERS.map((slider) => (
            <label key={slider.key}>
              <span>{slider.label}</span>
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
            回到「{STRICTNESS.find((option) => option.value === current.strictness)?.label}」的預設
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
      <h2 id="metronome-title">節拍器</h2>
      <div class="row">
        <label class="field">
          速度（BPM）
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
          每小節拍數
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
      <div class="row">
        <button type="button" id="metro-toggle" class={`button ${running ? "" : "primary"}`} onClick={() => (running ? stopMetronome() : startMetronome(bpm.value, beats.value))}>
          {running ? "停止" : "開始"}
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
  const text = useSignal("");
  const busy = useSignal(false);

  const look = async (asked: boolean) => {
    busy.value = true;
    if (asked) {
      text.value = "檢查中…";
    }
    try {
      update.value = await findUpdate();
      text.value = update.value === null && asked ? "已經是最新版" : "";
    } catch (error) {
      // Being offline is no news unless it was asked for.
      text.value = asked ? `檢查更新失敗：${error instanceof Error ? error.message : String(error)}` : "";
    }
    busy.value = false;
  };

  const install = async (found: AvailableUpdate) => {
    busy.value = true;
    try {
      await found.install((share) => {
        text.value = share === null ? "下載中…" : `下載中… ${Math.round(share * 100)}%`;
      });
    } catch (error) {
      text.value = `更新失敗：${error instanceof Error ? error.message : String(error)}`;
      busy.value = false;
    }
  };

  useEffect(() => {
    if (isDesktopApp()) {
      void appVersion().then((value) => {
        version.value = value;
      });
      void look(false);
    }
  }, []);

  const goal = settings.value.dailyGoalMinutes;
  return (
    <section class="card stack" aria-labelledby="about-title">
      <h2 id="about-title">其他</h2>
      <label class="field">
        每天的練習目標（分鐘）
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
            {update.value === null ? "檢查更新" : `更新到 ${update.value.version} 並重新啟動`}
          </button>
          <span id="update-text" class="small muted" role="status">
            {text.value}
          </span>
        </div>
      ) : (
        <p class="small muted">這是瀏覽器版，重新整理頁面就是最新版。</p>
      )}
    </section>
  );
}

export function Setup() {
  return (
    <div class="column" style={{ gap: "24px" }}>
      <header>
        <h1>輸入與校正</h1>
        <p class="muted" style={{ marginTop: "4px" }}>
          換了麥克風、錄音介面或耳機之後，照順序做一次。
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
