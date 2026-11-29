import { useEffect, useRef } from "preact/hooks";
import { laneNotes, laneStrings, type LaneNote } from "../../lane";
import { planPass, type PassPlan, stepsFor } from "../../plan";
import {
  bars,
  currentStep,
  type Outcome,
  outcomes,
  passBpm,
  passDetail,
  passPlan,
  passSeconds,
  recording,
  scoreTempo,
  steps,
} from "../engine";
import { t } from "../i18n";
import { choice } from "../store";

/** Where the line of what is due now stands, as a share of the width. */
const NOW_AT = 0.2;

/** Seconds of what is to come that are in view, at least and at most; two bars if that lies between. */
const AHEAD = [2.5, 6];

/** Pixels that a second takes up at the least. */
const CLOSEST = 110;

/** Seconds before the first bar that are shown while nothing is going. */
const AT_REST = -0.6;

/** Heights in pixels: the room above the strings, and below them. */
const HEAD = 24;
const FOOT = 12;

/** What is drawn of a pass. */
interface Model {
  plan: PassPlan;
  notes: LaneNote[];
  strings: number;
  ahead: number;
  /** The number of the first bar, counted from one. */
  firstBar: number;
}

/**
 * The colours of the app, read from the page once, each as `#rrggbb`. The
 * page may write them any way: a built app has `#fff` where the source has
 * `#ffffff`. The canvas spells out whatever it is given.
 */
function palette(element: Element, context: CanvasRenderingContext2D): Record<string, string> {
  const style = getComputedStyle(element);
  const names = ["surface", "wash", "ink", "muted", "line", "hairline", "rule", "focus", "hit-fill", "off-fill", "miss", "miss-wash"];
  return Object.fromEntries(
    names.map((name) => {
      context.fillStyle = "#000000";
      context.fillStyle = style.getPropertyValue(`--${name}`).trim();
      return [name, String(context.fillStyle)];
    }),
  );
}

function chip(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  context.beginPath();
  context.roundRect(x - width / 2, y - height / 2, width, height, 6);
}

/** Draws the lane as it stands `time` seconds into the pass. */
function draw(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
  model: Model,
  decided: readonly (Outcome | null)[],
  due: number,
  colours: Record<string, string>,
  numeral: string,
): void {
  const nowX = Math.round(width * NOW_AT);
  // In a narrow window less of what is to come is shown, so that it does not crowd.
  const scale = Math.max(CLOSEST, (width - nowX) / model.ahead);
  const xOf = (at: number) => nowX + (at - time) * scale;
  const row = (height - HEAD - FOOT) / model.strings;
  const yOf = (string: number) => HEAD + row * (string - 0.5);

  context.clearRect(0, 0, width, height);
  context.fillStyle = colours.surface;
  context.fillRect(0, 0, width, height);

  // The beats, the bars marked and numbered.
  context.font = `500 11px ${numeral}`;
  context.textBaseline = "top";
  context.textAlign = "left";
  let bar = model.firstBar - 1;
  for (const click of model.plan.clicks) {
    if (click.offset >= 0 && click.accent) {
      bar++;
    }
    const x = Math.round(xOf(click.offset)) + 0.5;
    if (x < -40 || x > width + 40) {
      continue;
    }
    context.strokeStyle = click.accent ? colours.rule : colours.hairline;
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(x, click.accent ? 4 : HEAD);
    context.lineTo(x, height - FOOT);
    context.stroke();
    if (click.accent && click.offset >= 0) {
      context.fillStyle = colours.muted;
      context.fillText(String(bar), x + 5, 5);
    }
  }
  const end = Math.round(xOf(model.plan.duration)) + 0.5;
  if (end > -40 && end < width + 40) {
    context.strokeStyle = colours.rule;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(end, HEAD);
    context.lineTo(end, height - FOOT);
    context.stroke();
  }

  // The strings.
  context.strokeStyle = colours.line;
  context.lineWidth = 1;
  for (let string = 1; string <= model.strings; string++) {
    const y = Math.round(yOf(string)) + 0.5;
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }

  // The notes: how long each sounds, then the note itself.
  const tall = Math.min(24, row - 3);
  context.font = `600 ${Math.min(14, tall - 6)}px ${numeral}`;
  context.textBaseline = "middle";
  context.textAlign = "center";
  const kindOf = (note: LaneNote) => decided[note.step]?.kind ?? null;
  for (const note of model.notes) {
    const from = xOf(note.time);
    const to = xOf(note.time + note.length) - 8;
    if (note.step < 0 || to < -20 || from > width + 20 || to - from < 14) {
      continue;
    }
    const kind = kindOf(note);
    context.fillStyle = kind === "hit" ? colours["hit-fill"] : kind === "miss" ? colours["miss-wash"] : kind === null ? colours.wash : colours["off-fill"];
    context.globalAlpha = kind === null ? 1 : 0.45;
    context.fillRect(from, yOf(note.string) - 3, to - from, 6);
    context.globalAlpha = 1;
  }
  for (const note of model.notes) {
    const x = xOf(note.time);
    const wide = Math.max(tall, context.measureText(note.label).width + 12);
    if (x < -wide || x > width + wide) {
      continue;
    }
    const y = yOf(note.string);
    if (note.step < 0) {
      // Left out of this pass: there, but faint, and not judged.
      chip(context, x, y, wide, tall);
      context.fillStyle = colours.surface;
      context.fill();
      context.lineWidth = 1;
      context.strokeStyle = colours.line;
      context.stroke();
      context.fillStyle = colours.rule;
      context.fillText(note.label, x, y + 1);
      continue;
    }
    const kind = kindOf(note);
    chip(context, x, y, wide, tall);
    context.fillStyle =
      kind === "hit" ? colours["hit-fill"] : kind === "miss" ? colours["miss-wash"] : kind === null ? colours.surface : colours["off-fill"];
    context.fill();
    context.lineWidth = note.step === due && kind === null ? 2.5 : 1.5;
    context.strokeStyle = kind === "miss" ? colours.miss : note.step === due && kind === null ? colours.focus : kind === null ? colours.ink : context.fillStyle;
    // A note that begins without a pluck has a broken outline.
    context.setLineDash(note.legato ? [4, 3] : []);
    context.stroke();
    context.setLineDash([]);
    context.fillStyle = kind === "hit" ? colours.surface : kind === "miss" ? colours.miss : colours.ink;
    context.fillText(note.label, x, y + 1);
  }

  // What has gone by stays to be seen for a moment, then fades out to the
  // left, where the strings are numbered.
  const fade = context.createLinearGradient(0, 0, nowX * 0.7, 0);
  fade.addColorStop(0, colours.surface);
  fade.addColorStop(0.25, colours.surface);
  // As clear as glass, in the colour of the ground, where that colour is one that can be made so.
  fade.addColorStop(1, /^#[0-9a-f]{6}$/i.test(colours.surface) ? `${colours.surface}00` : "rgba(255, 255, 255, 0)");
  context.fillStyle = fade;
  context.fillRect(0, 0, nowX, height);
  context.font = `500 11px ${numeral}`;
  context.textAlign = "left";
  context.fillStyle = colours.muted;
  for (let string = 1; string <= model.strings; string++) {
    context.fillText(String(string), 10, yOf(string) + 1);
  }
  context.strokeStyle = colours.ink;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(nowX, 2);
  context.lineTo(nowX, height - 2);
  context.stroke();
}

/**
 * The notes of the pass scrolling by, each on the line of its string: it
 * is due when it reaches the line near the left. While nothing is going,
 * the beginning of the chosen bars stands still.
 */
export function Lane() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d") ?? null;
    if (element === null || context === null) {
      return;
    }
    const colours = palette(element, context);
    const numeral = getComputedStyle(element).getPropertyValue("--numeral").trim() || "sans-serif";
    let frame = 0;
    let drawn = "";
    let model: Model | null = null;
    let madeFrom: unknown[] = [];

    const tick = () => {
      frame = requestAnimationFrame(tick);
      const set = choice.peek();
      const going = passPlan.peek();
      const placed = recording.peek()?.placement ?? null;
      const recorded = set.recording && placed !== null && (recording.peek()?.stems.some((stem) => stem.on) ?? false);
      const all = steps.peek();
      const timing = bars.peek();
      // While a pass goes, it is the pass that is shown; otherwise what the next one would be.
      const bpm = going !== null ? going.bpm : ((placed !== null && recorded ? placed.bpm : scoreTempo()) * set.speed) / 100;
      const detail = going !== null ? passDetail.peek() : set.detail;
      const from = [going, all, timing, set.from, set.to, bpm, detail];
      if (from.some((value, i) => value !== madeFrom[i])) {
        madeFrom = from;
        const asked = stepsFor(all, timing, set.from, set.to, detail);
        const plan = going ?? planPass(asked, timing, set.from, set.to, bpm);
        const twoBars = 2 * plan.countIn;
        const left = asked === all ? [] : all.filter((step) => step.bar >= set.from && step.bar <= set.to && !asked.includes(step));
        model = {
          plan,
          notes: laneNotes(asked, plan, bpm, left, timing[set.from]?.tick ?? 0),
          strings: laneStrings(all),
          ahead: Math.max(AHEAD[0], Math.min(AHEAD[1], twoBars)),
          firstBar: set.from + 1,
        };
        drawn = "";
      }
      if (model === null) {
        return;
      }
      const width = element.clientWidth;
      const height = element.clientHeight;
      const ratio = window.devicePixelRatio || 1;
      if (element.width !== Math.round(width * ratio) || element.height !== Math.round(height * ratio)) {
        element.width = Math.round(width * ratio);
        element.height = Math.round(height * ratio);
        drawn = "";
      }
      const time = passSeconds() ?? AT_REST;
      // How a pass went is shown while it goes; at rest the notes are as they come.
      const decided = passSeconds() === null ? [] : outcomes.peek();
      const state = `${time.toFixed(4)}|${currentStep.peek()}|${decided.map((one) => one?.kind[0] ?? "-").join("")}|${passBpm.peek()}`;
      if (state === drawn || width === 0) {
        return;
      }
      drawn = state;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw(context, width, height, time, model, decided, passSeconds() === null ? -1 : currentStep.peek(), colours, numeral);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div class="lane">
      <canvas ref={canvas} id="lane" role="img" aria-label={t("practice.laneLabel")} />
    </div>
  );
}
