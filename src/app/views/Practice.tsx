import * as alphaTab from "@coderline/alphatab";
import { useSignal, useSignalEffect } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import {
  attempts,
  bars,
  canExport,
  chooseTrack,
  clipped,
  countIn,
  currentStep,
  exportSample,
  heardNote,
  inputError,
  inputLabel,
  levelDb,
  listen,
  listening,
  mode,
  outcomes,
  passBpm,
  passes,
  passNumber,
  passSpeed,
  phase,
  piece,
  pieceError,
  rangeSteps,
  retried,
  score,
  scoreTempo,
  startPractice,
  stopPractice,
  trackIndex,
} from "../engine";
import type { PassRecord } from "../history";
import { choice, choose, hrefTo } from "../store";

const milliseconds = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(value)}`;

/** The score, with the step that is due highlighted and outcomes marked. */
function Sheet() {
  const host = useRef<HTMLDivElement>(null);
  const marks = useRef<HTMLDivElement>(null);
  const highlight = useRef<HTMLDivElement>(null);
  const api = useRef<alphaTab.AlphaTabApi | null>(null);
  /** Whether alphaTab is set up, and how often it has laid the score out. */
  const ready = useSignal(false);
  const rendered = useSignal(0);

  useEffect(() => {
    if (host.current === null) {
      return;
    }
    const created = new alphaTab.AlphaTabApi(host.current, {
      core: { fontDirectory: `${import.meta.env.BASE_URL}font/` },
      player: { enablePlayer: false },
    });
    created.postRenderFinished.on(() => {
      rendered.value++;
    });
    api.current = created;
    ready.value = true;
    return () => {
      api.current = null;
      created.destroy();
    };
  }, []);

  useSignalEffect(() => {
    const shown = score.value;
    const track = trackIndex.value;
    if (ready.value && shown !== null) {
      api.current?.renderScore(shown, [track]);
    }
  });

  useSignalEffect(() => {
    rendered.value;
    const box = highlight.current;
    const step = rangeSteps.value[currentStep.value];
    const bounds = step === undefined ? null : (api.current?.boundsLookup?.findBeat(step.beat) ?? null);
    if (box === null) {
      return;
    }
    box.hidden = bounds === null;
    if (bounds === null) {
      return;
    }
    const beat = bounds.visualBounds;
    const bar = bounds.barBounds.masterBarBounds.visualBounds;
    box.style.left = `${beat.x - 4}px`;
    box.style.width = `${beat.w + 8}px`;
    box.style.top = `${bar.y}px`;
    box.style.height = `${bar.h}px`;
    box.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  });

  useSignalEffect(() => {
    rendered.value;
    const layer = marks.current;
    if (layer === null) {
      return;
    }
    layer.replaceChildren();
    outcomes.value.forEach((outcome, i) => {
      const step = rangeSteps.value[i];
      const bounds =
        outcome === null || step === undefined ? null : (api.current?.boundsLookup?.findBeat(step.beat) ?? null);
      if (outcome === null || bounds === null) {
        return;
      }
      const beat = bounds.visualBounds;
      const bar = bounds.barBounds.masterBarBounds.visualBounds;
      const width = Math.max(beat.w, 12) + 6;
      const mark = document.createElement("div");
      mark.className = `mark ${outcome.kind}`;
      mark.style.left = `${beat.x + beat.w / 2 - width / 2}px`;
      mark.style.width = `${width}px`;
      mark.style.top = `${bar.y + bar.h + 2}px`;
      layer.append(mark);
      const text =
        outcome.kind === "miss"
          ? outcome.text
          : outcome.kind !== "hit" && outcome.error !== null
            ? milliseconds(Math.round(outcome.error * 1000))
            : "";
      if (text !== "") {
        const label = document.createElement("div");
        label.className = `mark-text ${outcome.kind}`;
        label.textContent = text;
        label.style.left = `${beat.x + beat.w / 2}px`;
        label.style.top = `${bar.y + bar.h + 9}px`;
        layer.append(label);
      }
    });
  });

  return (
    <section class="card sheet" aria-label="樂譜">
      <div class="sheet-wrap">
        <div ref={host} />
        <div ref={marks} id="marks" />
        <div ref={highlight} class="highlight" hidden />
      </div>
    </section>
  );
}

function InputChip() {
  const level = levelDb.value;
  if (!listening.value) {
    return (
      <button type="button" class="chip" onClick={() => void listen()}>
        <span class="dot" />
        開始聆聽
      </button>
    );
  }
  const share = level === null ? 0 : Math.max(0, Math.min(1, (level + 70) / 70));
  return (
    <a class="chip" href={hrefTo("setup")} id="input-chip">
      <span class={`dot ${clipped.value ? "alert" : "on"}`} />
      <span>{clipped.value ? "過載，請調低輸入增益" : inputLabel.value}</span>
      <div class="meter" style={{ width: "96px" }} role="img" aria-label={`輸入音量 ${level ?? "—"} dBFS`}>
        <div style={{ width: `${(share * 100).toFixed(0)}%` }} />
      </div>
      <span class="num muted">{level === null ? "—" : `${level} dB`}</span>
    </a>
  );
}

function Toolbar() {
  const set = choice.value;
  const running = phase.value === "countIn" || phase.value === "playing";
  const count = bars.value.length;
  const bpm = Math.round((scoreTempo() * set.speed) / 100);
  const steps = rangeSteps.value.length;
  const done = outcomes.value.filter((outcome) => outcome !== null).length;
  const speedTo = (speed: number) => choose({ speed: Math.max(20, Math.min(200, Math.round(speed))) });
  const barTo = (key: "from" | "to", value: string) => {
    const bar = Math.max(0, Math.min(count - 1, Math.round(Number(value)) - 1));
    if (Number.isFinite(bar)) {
      choose(key === "from" ? { from: bar, to: Math.max(bar, set.to) } : { to: bar, from: Math.min(bar, set.from) });
    }
  };
  const start = () =>
    void startPractice({
      mode: set.mode,
      from: set.from,
      to: set.to,
      speed: set.speed,
      loop: set.loop,
      autoSpeed: set.autoSpeed,
      click: set.click,
    });

  let progress = "";
  if (phase.value === "countIn") {
    progress = `預備 ${countIn.value ?? ""}`;
  } else if (phase.value === "playing") {
    progress =
      mode.value === "tempo"
        ? `第 ${passNumber.value} 輪 · ${currentStep.value + 1} / ${steps}`
        : `${done} / ${steps}`;
  } else if (phase.value === "finished") {
    progress = "完成";
  } else if (phase.value === "stopped") {
    progress = "已停止";
  }

  return (
    <section class="card row toolbar" aria-label="練習設定">
      {running ? (
        <button type="button" id="start" class="button primary large" onClick={stopPractice}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
            <rect x="1" y="1" width="12" height="12" rx="2" fill="currentColor" />
          </svg>
          停止
        </button>
      ) : (
        <button type="button" id="start" class="button primary large" onClick={start} disabled={steps === 0 && count === 0}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
            <path d="M2 1l11 6-11 6z" fill="currentColor" />
          </svg>
          {phase.value === "idle" ? "開始" : "再練一次"}
        </button>
      )}

      <div class="segmented" role="group" aria-label="模式">
        <button type="button" id="mode-wait" aria-pressed={set.mode === "wait"} disabled={running} onClick={() => choose({ mode: "wait" })}>
          等待模式
        </button>
        <button type="button" id="mode-tempo" aria-pressed={set.mode === "tempo"} disabled={running} onClick={() => choose({ mode: "tempo" })}>
          節拍模式
        </button>
      </div>

      {set.mode === "tempo" && (
        <div class="row">
          <span class="small muted">速度</span>
          <button type="button" class="button square" aria-label="降低速度" disabled={running} onClick={() => speedTo(set.speed - 5)}>
            −
          </button>
          <div class="speed">
            <label>
              <span class="sr-only">速度（百分比）</span>
              <input
                id="speed"
                type="number"
                min="20"
                max="200"
                step="5"
                value={running ? passSpeed.value : set.speed}
                disabled={running}
                onChange={(event) => speedTo(Number(event.currentTarget.value) || 100)}
              />
              <span class="num" style={{ fontSize: "16px", fontWeight: 700 }}>
                %
              </span>
            </label>
            <div class="num small muted">{running ? passBpm.value : bpm} BPM</div>
          </div>
          <button type="button" class="button square" aria-label="提高速度" disabled={running} onClick={() => speedTo(set.speed + 5)}>
            +
          </button>
        </div>
      )}

      <div class="row" style={{ gap: "8px" }}>
        <label class="field">
          小節
          <input id="bar-from" type="number" min="1" max={count} value={set.from + 1} disabled={running} onChange={(event) => barTo("from", event.currentTarget.value)} />
        </label>
        <label class="field">
          到
          <input id="bar-to" type="number" min="1" max={count} value={set.to + 1} disabled={running} onChange={(event) => barTo("to", event.currentTarget.value)} />
        </label>
      </div>

      {set.mode === "tempo" && (
        <div class="row" style={{ gap: "8px" }}>
          <button type="button" id="loop" class="button" aria-pressed={set.loop} disabled={running} onClick={() => choose({ loop: !set.loop })}>
            循環
          </button>
          <button
            type="button"
            id="auto-speed"
            class="button"
            aria-pressed={set.loop && set.autoSpeed}
            disabled={running || !set.loop}
            onClick={() => choose({ autoSpeed: !set.autoSpeed })}
          >
            自動加速
          </button>
          <button type="button" id="click" class="button" aria-pressed={set.click} disabled={running} onClick={() => choose({ click: !set.click })}>
            節拍器
          </button>
        </div>
      )}

      <div id="progress" class="muted" role="status" style={{ marginLeft: "auto" }}>
        {progress}
      </div>
    </section>
  );
}

/** How the last notes sat against the beat. */
function TimingMeter() {
  const recent = outcomes.value
    .filter((outcome) => outcome !== null && outcome.kind !== "miss" && outcome.error !== null)
    .slice(-8);
  return (
    <div class="card" style={{ flex: "2 1 420px" }}>
      <div class="row spread small muted">
        <span>偏早</span>
        <span>與節拍的誤差（毫秒）</span>
        <span>偏晚</span>
      </div>
      <div class="timing" role="img" aria-label={`最近 ${recent.length} 個音與節拍的誤差`}>
        <div class="zone" />
        <div class="centre" />
        {recent.map((outcome, i) => {
          const ms = Math.max(-150, Math.min(150, (outcome?.error ?? 0) * 1000));
          return (
            <div
              key={i}
              class={`blip ${outcome?.kind === "hit" ? "" : "off"}`}
              style={{ left: `${50 + (ms / 150) * 50}%`, opacity: 0.35 + (0.65 * (i + 1)) / recent.length }}
            />
          );
        })}
      </div>
      <div class="scale">
        <span>−150</span>
        <span>−50</span>
        <span>0</span>
        <span>+50</span>
        <span>+150</span>
      </div>
    </div>
  );
}

function Feedback() {
  const steps = rangeSteps.value;
  const step = steps[currentStep.value];
  if (step === undefined) {
    return null;
  }
  const next = steps[currentStep.value + 1];
  const decided = outcomes.value.filter((outcome) => outcome !== null);
  const hits = decided.filter((outcome) => outcome?.kind !== "miss").length;
  return (
    <section class="cards" aria-label="即時回饋">
      <div class="card" style={{ flex: "1 1 260px" }}>
        <div class="small muted">{phase.value === "countIn" ? "準備" : "現在"}</div>
        <div id="expected-label" class={`now ${step.label.length > 12 ? "long" : ""}`}>
          {step.label}
        </div>
        {next !== undefined && <div class="small muted" style={{ marginTop: "8px" }}>接著：{next.label}</div>}
      </div>
      {mode.value === "tempo" ? (
        <>
          <TimingMeter />
          <div class="card stack" style={{ flex: "1 1 220px", gap: "8px" }}>
            <div class="small muted">這一輪</div>
            <div class="figure">
              {hits} / {decided.length} <small>命中</small>
            </div>
            <div class="small muted">
              {passSpeed.value}% · {passBpm.value} BPM
            </div>
          </div>
        </>
      ) : (
        <div class="card stack" style={{ flex: "2 1 420px", gap: "8px" }}>
          <div class="small muted">聽到的音</div>
          <div class="figure">{heardNote.value === "" ? "—" : heardNote.value}</div>
          <div class="small muted">
            彈對才會前進。
            {attempts.value > 1 ? `這個音已經試了 ${attempts.value} 次。` : ""}
          </div>
        </div>
      )}
    </section>
  );
}

function describePass(pass: PassRecord): string {
  if (pass.bias === null || Math.abs(pass.bias) < 15) {
    return "沒有明顯搶拍或拖拍";
  }
  return pass.bias < 0 ? `整體偏早 ${-pass.bias} 毫秒` : `整體偏晚 ${pass.bias} 毫秒`;
}

function TempoResults() {
  const all = passes.value;
  const last = all[all.length - 1];
  if (last === undefined) {
    return <p class="muted">還沒有彈完一輪。</p>;
  }
  const first = all[0];
  const errors = all.flatMap((pass) => pass.errors);
  // Counts by how far from the beat, in steps of 25 ms from −150 to +150.
  const bins = Array.from({ length: 12 }, () => 0);
  for (const error of errors) {
    bins[Math.max(0, Math.min(11, Math.floor((error + 150) / 25)))]++;
  }
  const tallest = Math.max(1, ...bins);
  const perBar = new Map<number, [number, number]>();
  for (const pass of all) {
    for (const [bar, hits, steps] of pass.bars) {
      const entry = perBar.get(bar) ?? [0, 0];
      perBar.set(bar, [entry[0] + hits, entry[1] + steps]);
    }
  }
  return (
    <>
      <h2 id="summary">
        {all.length > 1 && last.speed !== first.speed
          ? `從 ${first.speed}% 練到 ${last.speed}%`
          : `${last.speed}%（${last.bpm} BPM）`}
      </h2>
      <div class="card stats">
        <div>
          <div class="small muted">最後一輪命中</div>
          <div class="figure">
            {last.hits} / {last.steps}
          </div>
        </div>
        <div>
          <div class="small muted">平均誤差</div>
          <div class="figure">
            {last.meanError ?? "—"} <small>毫秒</small>
          </div>
        </div>
        <div>
          <div class="small muted">整體傾向</div>
          <div style={{ fontSize: "18px", fontWeight: 700, lineHeight: 2 }}>{describePass(last)}</div>
        </div>
      </div>
      <div class="cards">
        <div class="card stack">
          <h2>每一輪</h2>
          <ol id="passes" class="plain stack" style={{ gap: "10px" }}>
            {all.map((pass, i) => (
              <li key={i} class="pass-line">
                <span class="num" style={{ flex: "0 0 52px", fontWeight: 700 }}>
                  {pass.speed}%
                </span>
                <div class="bar" aria-hidden="true">
                  <div class={pass.hits / pass.steps >= 0.9 ? "" : "short"} style={{ width: `${(pass.hits / pass.steps) * 100}%` }} />
                </div>
                <span class="num" style={{ flex: "0 0 64px", textAlign: "right" }}>
                  {pass.hits} / {pass.steps}
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div class="card stack">
          <h2>早晚的分布</h2>
          <div class="bins" role="img" aria-label={`${errors.length} 個音與節拍的誤差分布`}>
            {bins.map((count, i) => (
              <div key={i} class={i >= 4 && i <= 7 ? "on-time" : ""} style={{ height: `${(count / tallest) * 100}%` }} />
            ))}
          </div>
          <div class="scale">
            <span>−150</span>
            <span>0</span>
            <span>+150 毫秒</span>
          </div>
        </div>
      </div>
      <div class="card stack">
        <h2>每個小節</h2>
        <div class="row" style={{ alignItems: "stretch" }}>
          {[...perBar].map(([bar, [hits, steps]]) => (
            <div key={bar} class={`bar-card ${hits / steps < 0.8 ? "weak" : ""}`}>
              <div class="row spread">
                <b>第 {bar} 小節</b>
                <span class="num">
                  {hits} / {steps}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function Results() {
  const note = useSignal("");
  const tempo = mode.value === "tempo";
  const done = outcomes.value.filter((outcome) => outcome !== null).length;
  return (
    <section class="stack" aria-label="練習結果" style={{ gap: "20px" }}>
      {tempo ? (
        <TempoResults />
      ) : (
        <h2 id="summary">
          {phase.value === "finished"
            ? `完成 ${done} 個步驟，其中 ${retried.value} 個彈了不只一次`
            : `彈到第 ${done} 個步驟，共 ${rangeSteps.value.length} 個`}
        </h2>
      )}
      {canExport.value && (
        <div class="card row">
          <label class="field grow">
            判定不對嗎？
            <input
              id="note"
              class="wide"
              type="text"
              placeholder="寫下哪裡不對，再匯出錄音給開發者"
              value={note.value}
              onInput={(event) => {
                note.value = event.currentTarget.value;
              }}
            />
          </label>
          <button type="button" id="export" class="button" onClick={() => exportSample(note.value)}>
            匯出樣本（WAV＋JSON）
          </button>
        </div>
      )}
    </section>
  );
}

export function Practice() {
  const opened = piece.value;
  const tracks = score.value?.tracks ?? [];
  const over = phase.value === "finished" || phase.value === "stopped";
  return (
    <div class="column">
      <header class="row">
        <div class="grow">
          <div class="small muted">
            <a class="muted" href={hrefTo("library")}>
              曲庫
            </a>{" "}
            / {opened?.kind === "file" ? "我的樂譜" : "基礎練習"}
          </div>
          <h1 id="piece-title">{opened?.name ?? "載入中…"}</h1>
        </div>
        {tracks.length > 1 && (
          <label class="field">
            音軌
            <select value={trackIndex.value} onChange={(event) => chooseTrack(Number(event.currentTarget.value))}>
              {tracks.map((track, i) => (
                <option key={i} value={i}>
                  {track.name || `音軌 ${i + 1}`}
                </option>
              ))}
            </select>
          </label>
        )}
        <InputChip />
      </header>
      {inputError.value !== "" && <div class="message" role="alert">{inputError.value}</div>}
      {pieceError.value !== "" && <div class="message" role="alert">{pieceError.value}</div>}
      <Toolbar />
      <Sheet />
      {over ? <Results /> : <Feedback />}
    </div>
  );
}
