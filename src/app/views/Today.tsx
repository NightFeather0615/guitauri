import { history, settings } from "../engine";
import { bestSpeed, lastSession, minutesOn, streak, weakBars, weekMinutes } from "../history";
import { hrefTo, practise } from "../store";
import { planToday } from "../today";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

export function Today() {
  const now = Date.now();
  const records = history.value;
  const goal = settings.value.dailyGoalMinutes;
  const minutes = Math.round(minutesOn(records, now));
  const plan = planToday(records, now);
  const next = plan.findIndex((item) => !item.done);
  const week = weekMinutes(records, now);
  const tallest = Math.max(goal, ...week);
  const today = (new Date(now).getDay() + 6) % 7;
  const weak = weakBars(records, now);
  const latest = records.length === 0 ? null : records.reduce((a, b) => (b.startedAt > a.startedAt ? b : a));
  const latestBest = latest === null ? null : bestSpeed(records, latest.source);
  const date = new Date(now);

  return (
    <div class="column" style={{ gap: "24px" }}>
      <header class="row" style={{ alignItems: "flex-end" }}>
        <div class="grow">
          <div class="small muted">
            {date.getMonth() + 1} 月 {date.getDate()} 日 星期{WEEKDAYS[today]}
          </div>
          <h1>今日練習</h1>
        </div>
        <div class="row" style={{ gap: "28px" }}>
          <div>
            <div class="figure">
              {minutes} <small class="muted">/ {goal} 分鐘</small>
            </div>
            <div class="small muted">今天已經練了</div>
          </div>
          <div>
            <div class="figure">
              {streak(records, now)} <small class="muted">天</small>
            </div>
            <div class="small muted">連續練習</div>
          </div>
        </div>
      </header>

      <div class="cards" style={{ alignItems: "flex-start" }}>
        <section class="card" style={{ flex: "2 1 520px" }} aria-labelledby="plan-title">
          <div class="row spread">
            <h2 id="plan-title">今天的計畫</h2>
            <span class="small muted">約 {plan.reduce((sum, item) => sum + item.minutes, 0)} 分鐘 · 依練習紀錄排定</span>
          </div>
          <ol class="plain plan" style={{ marginTop: "14px" }}>
            {plan.map((item, i) => (
              <li key={item.source}>
                <div class={`badge ${item.done ? "done" : i === next ? "next" : ""}`} aria-hidden="true">
                  {item.done ? "✓" : i + 1}
                </div>
                <div class="grow">
                  <div style={{ fontSize: "16px", fontWeight: 500 }}>{item.name}</div>
                  <div class="small muted">{item.detail}</div>
                </div>
                <div class="num small muted" style={{ minWidth: "56px" }}>
                  {item.minutes} 分鐘
                </div>
                {item.done && <span class="small good">{item.result}</span>}
                <button
                  type="button"
                  class={`button ${i === next ? "primary" : ""}`}
                  aria-label={`${item.done ? "再練" : "開始"} ${item.name}`}
                  onClick={() => practise(item.source, { mode: item.mode, speed: item.speed, loop: item.loop, autoSpeed: true })}
                >
                  {item.done ? "再練" : "開始"}
                </button>
              </li>
            ))}
          </ol>
        </section>

        <div class="stack" style={{ flex: "1 1 300px", gap: "20px" }}>
          <section class="card stack" aria-labelledby="week-title">
            <h2 id="week-title">這一週</h2>
            <div class="week" role="img" aria-label={`本週每天的練習分鐘數：${week.map((value, i) => `週${WEEKDAYS[i]} ${Math.round(value)}`).join("，")}`}>
              {week.map((value, i) => (
                <div key={i}>
                  <div
                    class={`bar ${i === today ? "today" : value >= goal ? "met" : ""}`}
                    style={{ height: `${(value / tallest) * 100}%` }}
                  />
                  {WEEKDAYS[i]}
                </div>
              ))}
            </div>
            <div class="small muted">
              目標每天 {goal} 分鐘。本週達標 {week.filter((value) => value >= goal).length} 天。
            </div>
          </section>

          <section class="card stack" aria-labelledby="weak-title">
            <h2 id="weak-title">需要加強</h2>
            {weak.length === 0 ? (
              <p class="small muted">用節拍模式練過幾輪之後，常彈錯的小節會列在這裡。</p>
            ) : (
              <ul class="plain stack" style={{ gap: "12px" }}>
                {weak.map((bar) => (
                  <li key={`${bar.source}-${bar.bar}`}>
                    <a href={hrefTo("practice", bar.source)} onClick={(event) => {
                      event.preventDefault();
                      practise(bar.source, { mode: "tempo", from: bar.bar - 1, to: bar.bar - 1, loop: true });
                    }}>
                      <div style={{ fontWeight: 500 }}>
                        {bar.name} 第 {bar.bar} 小節
                      </div>
                    </a>
                    <div class="small muted">
                      最近兩週 {bar.steps} 個音命中 {bar.hits} 個
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {latest !== null && (
        <section class="card row" aria-labelledby="resume-title">
          <div class="grow">
            <h2 id="resume-title" class="small muted" style={{ fontWeight: 500, fontSize: "13px" }}>
              接著上次
            </h2>
            <div style={{ fontSize: "18px", fontWeight: 700 }}>{latest.name}</div>
            <div class="small muted">
              {latestBest === null ? "還沒有一輪命中九成" : `最佳速度 ${latestBest}%`}
              {lastSession(records, latest.source)?.mode === "wait" ? " · 上次用等待模式" : ""}
            </div>
          </div>
          <button type="button" class="button" onClick={() => practise(latest.source, latestBest === null ? {} : { mode: "tempo", speed: latestBest, loop: true })}>
            繼續練
          </button>
        </section>
      )}
    </div>
  );
}
