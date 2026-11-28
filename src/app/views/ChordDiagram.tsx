import type { Chord } from "../../chords";
import { t } from "../i18n";

/** Frets drawn in a chord diagram. */
const FRETS_DRAWN = 4;

/**
 * A chord as a diagram of the fretboard: strings upright, the nut on top.
 * A chord further up the neck is drawn from its lowest fret, which is then
 * numbered at the side.
 */
export function ChordDiagram({ chord }: { chord: Chord }) {
  const left = 22;
  const top = 22;
  const gap = 16;
  const fret = 20;
  const width = left * 2 + gap * 5;
  const height = top + fret * FRETS_DRAWN + 8;
  const frets = chord.frets.map((one) => (one === null ? t("changes.muted") : String(one))).join(", ");
  const fretted = chord.frets.filter((one): one is number => one !== null && one > 0);
  const first = Math.max(...fretted) > FRETS_DRAWN ? Math.min(...fretted) : 1;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={t("changes.diagram", { chord: chord.name, frets })}
      fill="none"
      stroke="currentColor"
    >
      <line x1={left} y1={top} x2={left + gap * 5} y2={top} stroke-width={first === 1 ? 4 : 1} />
      {first > 1 && (
        <text
          class="num"
          x={left - 10}
          y={top + fret * 0.5}
          text-anchor="end"
          dominant-baseline="central"
          font-size="12"
          fill="currentColor"
          stroke="none"
        >
          {first}
        </text>
      )}
      {Array.from({ length: FRETS_DRAWN }, (_, i) => (
        <line key={`f${i}`} x1={left} y1={top + fret * (i + 1)} x2={left + gap * 5} y2={top + fret * (i + 1)} stroke-width="1" />
      ))}
      {chord.frets.map((_, i) => (
        <line key={`s${i}`} x1={left + gap * i} y1={top} x2={left + gap * i} y2={top + fret * FRETS_DRAWN} stroke-width="1" />
      ))}
      {chord.frets.map((one, i) => {
        const x = left + gap * i;
        if (one === null) {
          return <path key={i} d={`M${x - 4} 6l8 8M${x + 4} 6l-8 8`} stroke-width="1.5" />;
        }
        if (one === 0) {
          return <circle key={i} cx={x} cy="10" r="4" stroke-width="1.5" />;
        }
        return <circle key={i} cx={x} cy={top + fret * (one - first + 0.5)} r="6" fill="currentColor" stroke="none" />;
      })}
    </svg>
  );
}
