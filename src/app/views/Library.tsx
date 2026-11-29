import { useSignal } from "@preact/signals";
import { useRef } from "preact/hooks";
import { history } from "../engine";
import {
  bestChanges,
  bestSpeed,
  changesPairs,
  strumPatterns,
  dayOf,
  lastRecord,
  type PracticeRecord,
} from "../history";
import { t } from "../i18n";
import { CHORD_GROUPS, CHORDS } from "../../chords";
import {
  chordCheckId,
  fingeringText,
  type Progression,
  progressionId,
  readBars,
  readChordCheck,
  readProgression,
} from "../../exercises";
import { addFile, EXERCISE_PIECES, nameOf, type Piece, removeFile } from "../library";
import { files, hrefTo, practise, practiseChanges, practiseStrum, practiseTuning, refreshFiles } from "../store";
import { BarsField } from "./Progression";

/** When something was last practised, in words. */
function lastPractised(records: readonly PracticeRecord[], id: string, now: number): string {
  const last = lastRecord(records, id);
  if (last === null) {
    return "—";
  }
  const days = Math.round(
    (new Date(dayOf(now)).getTime() - new Date(dayOf(last.startedAt)).getTime()) / 86400000,
  );
  return days <= 0 ? t("library.today") : days === 1 ? t("library.yesterday") : t("library.daysAgo", { days });
}

function Row({ piece, onRemove }: { piece: Piece; onRemove?: () => void }) {
  const records = history.value;
  const best = bestSpeed(records, piece.id);
  const practised = lastRecord(records, piece.id) !== null;
  const name = nameOf(piece.id, piece.name);
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>
        {best === null ? (
          <span class="muted">{t(practised ? "library.noGoodPass" : "library.never")}</span>
        ) : (
          <div class="row" style={{ gap: "10px" }}>
            <div class="meter" style={{ width: "72px" }} aria-hidden="true">
              <div style={{ width: `${Math.min(100, best)}%`, background: best >= 100 ? "var(--hit-fill)" : undefined }} />
            </div>
            <span class="num">{t("library.bestSpeed", { speed: best })}</span>
          </div>
        )}
      </td>
      <td class="muted">{lastPractised(records, piece.id, Date.now())}</td>
      <td>
        <div class="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
          {onRemove !== undefined && (
            <button type="button" class="button" aria-label={t("library.removeItem", { name })} onClick={onRemove}>
              {t("library.remove")}
            </button>
          )}
          <button type="button" class="button" aria-label={t("library.practiseItem", { name })} onClick={() => practise(piece.id)}>
            {t("library.practise")}
          </button>
        </div>
      </td>
    </tr>
  );
}

function Table({ pieces, removable }: { pieces: Piece[]; removable: boolean }) {
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">{t("library.name")}</th>
          <th scope="col">{t("library.best")}</th>
          <th scope="col">{t("library.last")}</th>
          <th scope="col">
            <span class="sr-only">{t("library.actions")}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {pieces.map((piece) => (
          <Row
            key={piece.id}
            piece={piece}
            onRemove={
              removable
                ? () => {
                    void removeFile(piece.id).then(refreshFiles);
                  }
                : undefined
            }
          />
        ))}
      </tbody>
    </table>
  );
}

/** Practice that is not played from a score. */
function Drills() {
  const records = history.value;
  const pairs = changesPairs(records);
  // The checks done so far, the latest first.
  const checked = [
    ...new Set(
      [...records]
        .sort((a, b) => b.startedAt - a.startedAt)
        .flatMap((record) => (readChordCheck(record.source) === undefined ? [] : [record.source])),
    ),
  ].flatMap((id) => {
    const check = readChordCheck(id);
    return check === undefined ? [] : [{ id, check }];
  });
  const chord = useSignal(checked[0]?.check.chord.name ?? CHORDS[0].name);
  const strummed = strumPatterns(records);
  // The progressions played so far, the latest first.
  const played = [
    ...new Set(
      [...records]
        .sort((a, b) => b.startedAt - a.startedAt)
        .flatMap((record) => (readProgression(record.source) === undefined ? [] : [record.source])),
    ),
  ];
  const progression = useSignal<Progression | undefined>(
    readProgression(played[0] ?? "") ?? readBars("G*2,C*2,D*2,G*2"),
  );
  return (
    <section class="stack" aria-labelledby="drills-title">
      <h2 id="drills-title">{t("library.drills")}</h2>
      <div class="card row" style={{ alignItems: "flex-start" }}>
        <div class="grow stack" style={{ gap: "8px" }}>
          <div style={{ fontSize: "16px", fontWeight: 700 }}>{t("changes.title")}</div>
          <div class="small muted">{t("changes.intro")}</div>
          {pairs.length === 0 ? (
            <div class="small muted">{t("changes.noPairs")}</div>
          ) : (
            <ul class="plain row" style={{ gap: "8px" }} aria-label={t("changes.pairs", { count: pairs.length })}>
              {pairs.slice(0, 6).map((pair) => {
                const best = bestChanges(records, pair.source);
                return (
                  <li key={pair.source}>
                    <a
                      class="chip"
                      href={hrefTo("changes", pair.chords.join("+"))}
                      onClick={(event) => {
                        event.preventDefault();
                        practiseChanges({ chords: pair.chords });
                      }}
                    >
                      <b>{pair.chords.join(" ↔ ")}</b>
                      {best !== null && <span class="num muted">{t("changes.rate", { rate: best })}</span>}
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <a id="open-changes" class="button primary" href={hrefTo("changes")}>
          {t("changes.open")}
        </a>
      </div>
      <div class="card row" style={{ alignItems: "flex-start" }}>
        <div class="grow stack" style={{ gap: "8px" }}>
          <div style={{ fontSize: "16px", fontWeight: 700 }}>{t("check.title")}</div>
          <div class="small muted">{t("check.intro")}</div>
          {checked.length > 0 && (
            <ul class="plain row" style={{ gap: "8px" }} aria-label={t("check.checked", { count: checked.length })}>
              {checked.slice(0, 8).map(({ id, check }) => (
                <li key={id}>
                  <a
                    class="chip"
                    href={hrefTo("practice", id)}
                    onClick={(event) => {
                      event.preventDefault();
                      practise(id, { mode: "wait" });
                    }}
                  >
                    <b>{check.chord.name}</b>
                    {!check.usual && <span class="num muted">{fingeringText(check.frets)}</span>}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
        <label class="field">
          <span class="sr-only">{t("check.chord")}</span>
          <select
            id="check-chord"
            value={chord.value}
            onChange={(event) => {
              chord.value = event.currentTarget.value;
            }}
          >
            {CHORD_GROUPS.map((group) => (
              <optgroup key={group} label={t(`chords.${group}`)}>
                {CHORDS.filter((one) => one.group === group).map((one) => (
                  <option key={one.name} value={one.name}>
                    {one.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <button
          type="button"
          id="open-check"
          class="button primary"
          onClick={() => practise(chordCheckId(chord.value), { mode: "wait" })}
        >
          {t("changes.open")}
        </button>
      </div>
      <div class="card row" style={{ alignItems: "flex-start" }}>
        <div class="grow stack" style={{ gap: "8px" }}>
          <div style={{ fontSize: "16px", fontWeight: 700 }}>{t("strum.title")}</div>
          <div class="small muted">{t("strum.intro")}</div>
          {strummed.length > 0 && (
            <ul class="plain row" style={{ gap: "8px" }} aria-label={t("strum.strummed", { count: strummed.length })}>
              {strummed.slice(0, 6).map((run) => (
                <li key={run.source}>
                  <button
                    type="button"
                    class="chip"
                    onClick={() => practiseStrum({ pattern: run.pattern, beats: run.beats, bpm: run.bpm })}
                  >
                    <b class="num">{run.pattern}</b>
                    <span class="num muted">{t("strum.atTempo", { bpm: run.bpm })}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <a id="open-strum" class="button primary" href={hrefTo("strum")}>
          {t("changes.open")}
        </a>
      </div>
      <div class="card row" style={{ alignItems: "flex-start" }}>
        <div class="grow stack" style={{ gap: "8px" }}>
          <div style={{ fontSize: "16px", fontWeight: 700 }}>{t("tuning.title")}</div>
          <div class="small muted">{t("tuning.intro")}</div>
        </div>
        <button type="button" id="open-tuning" class="button primary" onClick={() => practiseTuning()}>
          {t("changes.open")}
        </button>
      </div>
      <div class="card stack">
        <div class="stack" style={{ gap: "8px" }}>
          <div style={{ fontSize: "16px", fontWeight: 700 }}>{t("progression.title")}</div>
          <div class="small muted">{t("progression.intro")}</div>
        </div>
        <div class="row" style={{ alignItems: "flex-start" }}>
          <BarsField
            id="progression-bars"
            progression={progression.value}
            onChange={(next) => {
              progression.value = next;
            }}
          />
          <button
            type="button"
            id="open-progression"
            class="button primary"
            style={{ marginTop: "22px" }}
            disabled={progression.value === undefined}
            onClick={() => {
              if (progression.value !== undefined) {
                practise(progressionId(progression.value), { mode: "wait" });
              }
            }}
          >
            {t("changes.open")}
          </button>
        </div>
        {played.length > 0 && (
          <ul class="plain row" style={{ gap: "8px" }} aria-label={t("progression.played", { count: played.length })}>
            {played.slice(0, 4).map((id) => (
              <li key={id}>
                <a
                  class="chip"
                  href={hrefTo("practice", id)}
                  onClick={(event) => {
                    event.preventDefault();
                    practise(id);
                  }}
                >
                  <b>{nameOf(id, "")}</b>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Whether what is dragged over the window is files. */
function holdsFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes("Files") === true;
}

export function Library() {
  const input = useRef<HTMLInputElement>(null);
  const over = useSignal(false);
  /** The files of the last import that could not be read, and why. */
  const errors = useSignal<{ name: string; reason: string }[]>([]);

  const importFiles = async (list: readonly File[]) => {
    errors.value = [];
    const failed: { name: string; reason: string }[] = [];
    for (const file of list) {
      try {
        await addFile(file.name, await file.arrayBuffer());
      } catch (reason) {
        failed.push({ name: file.name, reason: reason instanceof Error ? reason.message : String(reason) });
      }
    }
    errors.value = failed;
    await refreshFiles();
  };

  return (
    <div class="column">
      <header class="row">
        <h1 class="grow">{t("nav.library")}</h1>
      </header>

      <Drills />

      <section class="stack" aria-labelledby="mine-title">
        <h2 id="mine-title">{t("library.mine")}</h2>
        {errors.value.length > 0 && (
          <ul class="plain message stack" role="alert" style={{ gap: "4px" }}>
            {errors.value.map((error, at) => (
              <li key={at}>{t("library.unreadable", error)}</li>
            ))}
          </ul>
        )}
        {files.value.length > 0 && (
          <div class="card table-scroll">
            <Table pieces={files.value} removable />
          </div>
        )}
        <div
          class={`drop row ${over.value ? "over" : ""}`}
          onDragOver={(event) => {
            if (holdsFiles(event)) {
              event.preventDefault();
              over.value = true;
            }
          }}
          onDragLeave={(event) => {
            // Going over what is in the box is not leaving it.
            if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
              over.value = false;
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            over.value = false;
            void importFiles([...(event.dataTransfer?.files ?? [])]);
          }}
        >
          <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
          </svg>
          <div class="grow stack" style={{ gap: "4px" }}>
            <div style={{ fontWeight: 500 }}>{t("library.dropTitle")}</div>
            <div class="small muted">{t("library.dropNote")}</div>
          </div>
          <button type="button" class="button primary" onClick={() => input.current?.click()}>
            {t("library.import")}
          </button>
          <input
            ref={input}
            id="import"
            type="file"
            multiple
            hidden
            accept=".gp,.gp3,.gp4,.gp5,.gpx,.musicxml,.mxl,.xml,.capx"
            onChange={(event) => {
              // The files are taken out of the field before it is cleared, which empties its list.
              void importFiles([...(event.currentTarget.files ?? [])]);
              event.currentTarget.value = "";
            }}
          />
        </div>
      </section>

      <section class="card table-scroll" aria-labelledby="basics-title">
        <div class="row spread" style={{ padding: "18px 20px 6px" }}>
          <h2 id="basics-title">{t("library.basics")}</h2>
          <span class="small muted">{t("library.count", { count: EXERCISE_PIECES.length })}</span>
        </div>
        <Table pieces={EXERCISE_PIECES} removable={false} />
      </section>
    </div>
  );
}
