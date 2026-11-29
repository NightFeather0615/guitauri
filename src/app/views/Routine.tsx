import { useSignal } from "@preact/signals";
import { CHORD_GROUPS, CHORDS } from "../../chords";
import { patternText, readPattern } from "../../dsp/strum";
import { progressionId, readBars, readChordCheck, readProgression } from "../../exercises";
import { download } from "../download";
import { history } from "../engine";
import { say, t } from "../i18n";
import { CHORD_PIECES, EXERCISE_PIECES, nameOf } from "../library";
import { packFileName, writePack } from "../pack";
import {
  completeUrl,
  courseOf,
  type Goal,
  MAX_BEATS,
  MAX_GOALS,
  MAX_ITEMS,
  MAX_LESSONS,
  MAX_MINUTES,
  MAX_PER_MINUTE,
  MAX_REFERENCES,
  newGoal,
  newItem,
  readReference,
  type Reference,
  type Routine as RoutineData,
  type RoutineItem,
  type SpeedGoal,
  STRUM_BARS,
  STRUM_BPM,
  type StrumGoal,
  TUNING_CENTS,
} from "../routine";
import { changeRoutine, files, hrefTo, planFrom, removeRoutine, route, routines } from "../store";
import { itemsFromPlan, planFromRoutine, planToday } from "../today";
import { itemName, pieceKnown, pieceName, ReferenceLink } from "./items";
import { BarsField } from "./Progression";

/** How long changes can be counted for, in seconds. */
const DURATIONS = [30, 60, 120];

/** The tempo a metronome is first set to, in beats a minute. */
const FIRST_BPM = 80;

function clamp(value: string, least: number, most: number, otherwise: number): number {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && value.trim() !== "" ? Math.max(least, Math.min(most, number)) : otherwise;
}

/** The chords to choose from, by kind. `taken` cannot be chosen. */
function ChordOptions({ taken }: { taken: string }) {
  return (
    <>
      {CHORD_GROUPS.map((group) => (
        <optgroup key={group} label={t(`chords.${group}`)}>
          {CHORDS.filter((chord) => chord.group === group).map((chord) => (
            <option key={chord.name} value={chord.name} disabled={chord.name === taken}>
              {chord.name}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

/**
 * What can be played from a score, to choose from: the exercises, the
 * player's own scores, and the checks of chords. `missing` stands for a
 * piece that is chosen but not in the library.
 */
function PieceOptions({ chosen, missing }: { chosen: string; missing: string }) {
  const listed = [...EXERCISE_PIECES, ...files.value, ...CHORD_PIECES].some((piece) => piece.id === chosen);
  return (
    <>
      {/* What is chosen without being listed: a score that is gone, a chord
          check in a fingering of its own, a progression of chords. */}
      {!listed && <option value={chosen}>{pieceKnown(chosen) ? nameOf(chosen, "") : missing}</option>}
      <optgroup label={t("library.basics")}>
        {EXERCISE_PIECES.map((piece) => (
          <option key={piece.id} value={piece.id}>
            {nameOf(piece.id, piece.name)}
          </option>
        ))}
      </optgroup>
      {files.value.length > 0 && (
        <optgroup label={t("library.mine")}>
          {files.value.map((piece) => (
            <option key={piece.id} value={piece.id}>
              {piece.name}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label={t("check.title")}>
        {CHORD_PIECES.map((piece) => (
          <option key={piece.id} value={piece.id}>
            {nameOf(piece.id, piece.name)}
          </option>
        ))}
      </optgroup>
    </>
  );
}

/** The name of a score of the library, to keep with what points at it. */
function scoreName(id: string): string {
  return files.value.find((file) => file.id === id)?.name ?? "";
}

/**
 * References, of an item or of a routine: those it has, and a line to add
 * one more.
 */
function LinksField({
  id,
  legend,
  most,
  references,
  onChange,
}: {
  id: string;
  legend: string;
  /** How many there may be. */
  most: number;
  references: Reference[];
  onChange: (next: Reference[]) => void;
}) {
  const label = useSignal("");
  const address = useSignal("");
  const place = useSignal("");
  const refused = useSignal(false);
  const empty = label.value.trim() === "" && address.value.trim() === "";
  const add = () => {
    const reference = readReference({
      label: label.value,
      url: completeUrl(address.value),
      at: place.value,
    });
    refused.value = reference === null;
    if (reference === null) {
      return;
    }
    onChange([...references, reference]);
    label.value = "";
    address.value = "";
    place.value = "";
  };
  const onEnter = (event: KeyboardEvent) => {
    if (event.key === "Enter" && !empty) {
      event.preventDefault();
      add();
    }
  };
  return (
    <fieldset class="stack" style={{ gap: "10px" }}>
      <legend class="small muted">{legend}</legend>
      {references.length > 0 && (
        <ul class="plain stack" style={{ gap: "8px" }}>
          {references.map((reference, i) => (
            <li key={i} class="row" style={{ gap: "8px" }}>
              <ReferenceLink reference={reference} />
              <span class="small muted grow" style={{ overflowWrap: "anywhere" }}>
                {reference.url ?? ""}
              </span>
              <button
                type="button"
                class="button"
                aria-label={t("routine.removeLink", { name: reference.label === "" ? (reference.url ?? "") : reference.label })}
                onClick={() => onChange(references.filter((_, at) => at !== i))}
              >
                {t("library.remove")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {references.length < most ? (
        <div class="row" style={{ gap: "8px", alignItems: "flex-end" }}>
          <label class="field vertical" style={{ flex: "1 1 160px" }}>
            {t("routine.linkLabel")}
            <input
              id={`${id}-link-label`}
              type="text"
              maxLength={120}
              value={label.value}
              onInput={(event) => {
                label.value = event.currentTarget.value;
                refused.value = false;
              }}
              onKeyDown={onEnter}
            />
          </label>
          <label class="field vertical" style={{ flex: "2 1 220px" }}>
            {t("routine.linkUrl")}
            <input
              id={`${id}-link-url`}
              type="url"
              inputMode="url"
              placeholder="https://"
              aria-invalid={refused.value}
              value={address.value}
              onInput={(event) => {
                address.value = event.currentTarget.value;
                refused.value = false;
              }}
              onKeyDown={onEnter}
            />
          </label>
          <label class="field vertical" style={{ flex: "0 1 110px" }}>
            {t("routine.linkAt")}
            <input
              id={`${id}-link-at`}
              type="text"
              maxLength={40}
              placeholder="1:20"
              style={{ width: "100%" }}
              value={place.value}
              onInput={(event) => {
                place.value = event.currentTarget.value;
              }}
              onKeyDown={onEnter}
            />
          </label>
          <button type="button" id={`${id}-link-add`} class="button" disabled={empty} onClick={add}>
            {t("routine.addLink")}
          </button>
        </div>
      ) : (
        <p class="small muted">{t("routine.linksFull", { count: most })}</p>
      )}
      {refused.value && (
        <div class="message" role="alert">
          {t("routine.badUrl")}
        </div>
      )}
    </fieldset>
  );
}

/** Everything about one item that can be set. */
function ItemForm({ item, onChange }: { item: RoutineItem; onChange: (next: RoutineItem) => void }) {
  const id = `item-${item.id}`;
  return (
    <div class="stack item-form" id={id}>
      <div class="row" style={{ alignItems: "flex-end" }}>
        <label class="field vertical grow">
          {t("routine.itemTitle")}
          <input
            id={`${id}-title`}
            type="text"
            maxLength={120}
            value={item.title}
            placeholder={itemName({ ...item, title: "" })}
            onChange={(event) => onChange({ ...item, title: event.currentTarget.value.trim() })}
          />
        </label>
        <label class="field vertical">
          {t("routine.minutes")}
          <input
            id={`${id}-minutes`}
            type="number"
            min="1"
            max={MAX_MINUTES}
            value={item.minutes}
            onChange={(event) =>
              onChange({ ...item, minutes: clamp(event.currentTarget.value, 1, MAX_MINUTES, item.minutes) })
            }
          />
        </label>
      </div>

      {item.kind === "piece" && (
        <div class="row" style={{ alignItems: "flex-end" }}>
          <label class="field vertical grow">
            {t("routine.piece")}
            <select
              id={`${id}-piece`}
              value={item.piece}
              onChange={(event) => {
                const piece = event.currentTarget.value;
                // Only the chord of a check can be left to the player.
                const choose = item.choose && readChordCheck(piece) !== undefined;
                onChange({ ...item, piece, pieceName: scoreName(piece), choose });
              }}
            >
              <PieceOptions chosen={item.piece} missing={itemName({ ...item, title: "" })} />
            </select>
          </label>
          {readProgression(item.piece) !== undefined && (
            <BarsField
              id={`${id}-bars`}
              progression={readProgression(item.piece)}
              onChange={(next) => onChange({ ...item, piece: progressionId(next), pieceName: "" })}
            />
          )}
          <div class="segmented" role="group" aria-label={t("practice.mode")}>
            <button type="button" aria-pressed={item.mode === "wait"} onClick={() => onChange({ ...item, mode: "wait" })}>
              {t("practice.waitMode")}
            </button>
            <button
              type="button"
              id={`${id}-tempo`}
              aria-pressed={item.mode === "tempo"}
              onClick={() => onChange({ ...item, mode: "tempo" })}
            >
              {t("practice.tempoMode")}
            </button>
          </div>
          {item.mode === "tempo" && (
            <>
              <label class="field">
                {t("routine.startSpeed")}
                <input
                  id={`${id}-speed`}
                  type="number"
                  min="20"
                  max="200"
                  step="5"
                  value={item.speed}
                  onChange={(event) => onChange({ ...item, speed: clamp(event.currentTarget.value, 20, 200, item.speed) })}
                />
              </label>
              <button type="button" class="button" aria-pressed={item.loop} onClick={() => onChange({ ...item, loop: !item.loop })}>
                {t("routine.loop")}
              </button>
            </>
          )}
        </div>
      )}

      {item.kind === "changes" && (
        <div class="row" style={{ alignItems: "flex-end" }}>
          {([0, 1] as const).map((place) => (
            <label key={place} class="field vertical">
              {t(place === 0 ? "changes.first" : "changes.second")}
              <select
                id={`${id}-chord-${place}`}
                value={item.chords[place]}
                onChange={(event) => {
                  const chosen = event.currentTarget.value;
                  onChange({ ...item, chords: place === 0 ? [chosen, item.chords[1]] : [item.chords[0], chosen] });
                }}
              >
                <ChordOptions taken={item.chords[1 - place]} />
              </select>
            </label>
          ))}
          <div class="stack" style={{ gap: "6px" }}>
            <span class="small muted">{t("changes.duration")}</span>
            <div class="segmented" role="group" aria-label={t("changes.duration")}>
              {DURATIONS.map((seconds) => (
                <button key={seconds} type="button" aria-pressed={item.seconds === seconds} onClick={() => onChange({ ...item, seconds })}>
                  {t("changes.seconds", { seconds })}
                </button>
              ))}
            </div>
          </div>
          <div class="stack" style={{ gap: "6px" }}>
            <span class="small muted">{t("changes.judging")}</span>
            <div class="segmented" role="group" aria-label={t("changes.judging")}>
              <button type="button" aria-pressed={!item.strict} onClick={() => onChange({ ...item, strict: false })}>
                {t("common.loose")}
              </button>
              <button type="button" aria-pressed={item.strict} onClick={() => onChange({ ...item, strict: true })}>
                {t("common.strict")}
              </button>
            </div>
          </div>
        </div>
      )}

      {(item.kind === "changes" || (item.kind === "piece" && readChordCheck(item.piece) !== undefined)) && (
        <label class="row check">
          <input
            type="checkbox"
            id={`${id}-choose`}
            checked={item.choose}
            onChange={(event) => onChange({ ...item, choose: event.currentTarget.checked })}
          />
          <span class="grow">
            {t(item.kind === "changes" ? "routine.chooseChords" : "routine.chooseChord")}
            <span class="small muted"> {t("routine.chooseNote")}</span>
          </span>
        </label>
      )}

      {item.kind === "strum" && (
        <div class="row" style={{ alignItems: "flex-end" }}>
          <PatternFields id={id} pattern={item.pattern} beats={item.beats} onChange={(next) => onChange({ ...item, ...next })} />
          {item.bpm !== null && <TempoField id={id} bpm={item.bpm} onChange={(bpm) => onChange({ ...item, bpm })} />}
          <label class="field vertical" style={{ flexBasis: "90px" }}>
            {t("strum.bars")}
            <input
              id={`${id}-bars`}
              type="number"
              min={STRUM_BARS.least}
              max={STRUM_BARS.most}
              value={item.bars}
              onChange={(event) =>
                onChange({ ...item, bars: clamp(event.currentTarget.value, STRUM_BARS.least, STRUM_BARS.most, item.bars) })
              }
            />
          </label>
        </div>
      )}

      {item.kind === "strum" && (
        <label class="row check">
          <input
            type="checkbox"
            id={`${id}-own-tempo`}
            checked={item.bpm === null}
            onChange={(event) => onChange({ ...item, bpm: event.currentTarget.checked ? null : STRUM_BPM.first })}
          />
          <span class="grow">
            {t("routine.chooseTempo")}
            <span class="small muted"> {t("routine.chooseTempoNote")}</span>
          </span>
        </label>
      )}

      {item.kind === "tuning" && (
        <label class="field">
          {t("tuning.within")}
          <input
            id={`${id}-cents`}
            type="number"
            min={TUNING_CENTS.least}
            max={TUNING_CENTS.most}
            value={item.cents}
            onChange={(event) =>
              onChange({ ...item, cents: clamp(event.currentTarget.value, TUNING_CENTS.least, TUNING_CENTS.most, item.cents) })
            }
          />
        </label>
      )}

      {item.kind === "timed" && (
        <div class="row">
          <button
            type="button"
            id={`${id}-metronome`}
            class="button"
            aria-pressed={item.bpm !== null}
            onClick={() => onChange({ ...item, bpm: item.bpm === null ? FIRST_BPM : null })}
          >
            {t("routine.metronome")}
          </button>
          {item.bpm !== null && (
            <label class="field">
              {t("setup.bpm")}
              <input
                id={`${id}-bpm`}
                type="number"
                min="30"
                max="300"
                value={item.bpm}
                onChange={(event) => onChange({ ...item, bpm: clamp(event.currentTarget.value, 30, 300, item.bpm ?? FIRST_BPM) })}
              />
            </label>
          )}
          {item.bpm !== null && (
            <label class="field">
              {t("setup.beatsPerBar")}
              <input
                id={`${id}-beats`}
                type="number"
                min="1"
                max={MAX_BEATS}
                value={item.beats}
                onChange={(event) => onChange({ ...item, beats: clamp(event.currentTarget.value, 1, MAX_BEATS, item.beats) })}
              />
            </label>
          )}
          <span class="small muted grow">{t("routine.timedNote")}</span>
        </div>
      )}

      <label class="field vertical">
        {t("routine.note")}
        <textarea
          id={`${id}-note`}
          rows={2}
          maxLength={2000}
          value={item.note}
          onChange={(event) => onChange({ ...item, note: event.currentTarget.value.trim() })}
        />
      </label>

      <LinksField
        id={id}
        legend={t("routine.links")}
        most={MAX_REFERENCES}
        references={item.references}
        onChange={(references) => onChange({ ...item, references })}
      />
    </div>
  );
}

/**
 * What a strumming pattern is set by, for an item or a goal: the strokes as
 * they are written and the beats of the bar. A pattern that does not read
 * is not taken, and the field says so.
 */
function PatternFields({
  id,
  pattern,
  beats,
  onChange,
}: {
  id: string;
  pattern: string;
  beats: number;
  onChange: (next: { pattern: string; beats: number }) => void;
}) {
  const wrong = useSignal(false);
  /** Takes the strokes and beats if they make a pattern together. */
  const take = (written: string, inBeats: number) => {
    const read = readPattern(written, inBeats);
    wrong.value = read === undefined;
    if (read !== undefined) {
      onChange({ pattern: patternText(read), beats: read.beats });
    }
  };
  return (
    <>
      <label class="field vertical grow" style={{ flexBasis: "200px" }}>
        {t("strum.pattern")}
        <input
          id={`${id}-pattern`}
          class="num"
          type="text"
          spellcheck={false}
          autocomplete="off"
          maxLength={48}
          value={pattern}
          aria-invalid={wrong.value}
          aria-describedby={`${id}-pattern-note`}
          onChange={(event) => take(event.currentTarget.value.trim(), beats)}
        />
        <span id={`${id}-pattern-note`} class={`small ${wrong.value ? "bad" : "muted"}`} role={wrong.value ? "alert" : undefined}>
          {t(wrong.value ? "strum.wrong" : "strum.written")}
        </span>
      </label>
      <label class="field vertical" style={{ flexBasis: "90px" }}>
        {t("setup.beatsPerBar")}
        <input
          id={`${id}-beats`}
          type="number"
          min="1"
          max={MAX_BEATS}
          value={beats}
          onChange={(event) => take(pattern, clamp(event.currentTarget.value, 1, MAX_BEATS, beats))}
        />
      </label>
    </>
  );
}

/** The tempo a pattern is strummed at, for an item or a goal. */
function TempoField({ id, bpm, onChange }: { id: string; bpm: number; onChange: (bpm: number) => void }) {
  return (
    <label class="field vertical" style={{ flexBasis: "90px" }}>
      {t("setup.bpm")}
      <input
        id={`${id}-bpm`}
        type="number"
        min={STRUM_BPM.least}
        max={STRUM_BPM.most}
        step="5"
        value={bpm}
        onChange={(event) => onChange(clamp(event.currentTarget.value, STRUM_BPM.least, STRUM_BPM.most, bpm))}
      />
    </label>
  );
}

/** What a goal for a speed is set by: the piece and the speed. */
function SpeedGoalFields({
  goal,
  index,
  onChange,
}: {
  goal: SpeedGoal;
  index: number;
  onChange: (next: SpeedGoal) => void;
}) {
  return (
    <>
      <label class="field vertical grow" style={{ flexBasis: "200px" }}>
        {t("routine.piece")}
        <select
          id={`goal-${index}-piece`}
          value={goal.piece}
          onChange={(event) => {
            const piece = event.currentTarget.value;
            onChange({ ...goal, piece, pieceName: scoreName(piece) });
          }}
        >
          <PieceOptions chosen={goal.piece} missing={pieceName(goal.piece, goal.pieceName)} />
        </select>
      </label>
      <label class="field vertical" style={{ flexBasis: "120px" }}>
        {t("routine.startSpeed")}
        <input
          id={`goal-${index}-speed`}
          type="number"
          min="20"
          max="200"
          step="5"
          value={goal.speed}
          onChange={(event) => onChange({ ...goal, speed: clamp(event.currentTarget.value, 20, 200, goal.speed) })}
        />
      </label>
    </>
  );
}

/** The goals of a routine, each set in its own line. */
function GoalsField({ goals, onChange }: { goals: Goal[]; onChange: (next: Goal[]) => void }) {
  const put = (next: Goal) => onChange(goals.map((goal) => (goal.id === next.id ? next : goal)));
  const full = goals.length >= MAX_GOALS;
  return (
    <section class="card stack" aria-labelledby="goals-title">
      <h2 id="goals-title">{t("routine.goals")}</h2>
      <p class="small muted">{t("routine.goalsNote")}</p>
      {goals.length > 0 && (
        <ul class="plain stack" style={{ gap: "10px" }}>
          {goals.map((goal, i) => (
            <li key={goal.id} class="row goal-row" style={{ alignItems: "flex-end" }}>
              {goal.kind === "changes" ? (
                <>
                  {([0, 1] as const).map((place) => (
                    <label key={place} class="field vertical">
                      {t(place === 0 ? "changes.first" : "changes.second")}
                      <select
                        id={`goal-${i}-chord-${place}`}
                        value={goal.chords[place]}
                        onChange={(event) => {
                          const chosen = event.currentTarget.value;
                          put({ ...goal, chords: place === 0 ? [chosen, goal.chords[1]] : [goal.chords[0], chosen] });
                        }}
                      >
                        <ChordOptions taken={goal.chords[1 - place]} />
                      </select>
                    </label>
                  ))}
                  <label class="field vertical grow" style={{ flexBasis: "120px" }}>
                    {t("routine.perMinute")}
                    <input
                      id={`goal-${i}-rate`}
                      type="number"
                      min="1"
                      max={MAX_PER_MINUTE}
                      value={goal.perMinute}
                      onChange={(event) =>
                        put({ ...goal, perMinute: clamp(event.currentTarget.value, 1, MAX_PER_MINUTE, goal.perMinute) })
                      }
                    />
                  </label>
                </>
              ) : goal.kind === "speed" ? (
                <SpeedGoalFields goal={goal} index={i} onChange={put} />
              ) : goal.kind === "strum" ? (
                <>
                  <PatternFields
                    id={`goal-${i}`}
                    pattern={goal.pattern}
                    beats={goal.beats}
                    onChange={(next) => put({ ...(goal satisfies StrumGoal), ...next })}
                  />
                  <TempoField id={`goal-${i}`} bpm={goal.bpm} onChange={(bpm) => put({ ...(goal satisfies StrumGoal), bpm })} />
                </>
              ) : (
                <label class="field vertical grow">
                  {t("routine.goalLabel")}
                  <input
                    id={`goal-${i}-label`}
                    type="text"
                    maxLength={120}
                    value={goal.label}
                    onChange={(event) => {
                      // A goal with nothing to tick off would not be kept.
                      const label = event.currentTarget.value.trim();
                      put({ ...goal, label: label === "" ? goal.label : label });
                    }}
                  />
                </label>
              )}
              <button
                type="button"
                class="button"
                aria-label={t("routine.removeGoal", { number: i + 1 })}
                onClick={() => onChange(goals.filter((one) => one.id !== goal.id))}
              >
                {t("library.remove")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div class="row">
        <button type="button" id="add-goal-changes" class="button" disabled={full} onClick={() => onChange([...goals, newGoal("changes")])}>
          {t("routine.addGoalChanges")}
        </button>
        <button
          type="button"
          id="add-goal-speed"
          class="button"
          disabled={full}
          onClick={() => onChange([...goals, newGoal("speed", EXERCISE_PIECES[0].id)])}
        >
          {t("routine.addGoalSpeed")}
        </button>
        <button type="button" id="add-goal-strum" class="button" disabled={full} onClick={() => onChange([...goals, newGoal("strum")])}>
          {t("routine.addGoalStrum")}
        </button>
        <button
          type="button"
          id="add-goal-check"
          class="button"
          disabled={full}
          onClick={() => onChange([...goals, newGoal("check", t("routine.goalLabelFirst"))])}
        >
          {t("routine.addGoalCheck")}
        </button>
      </div>
    </section>
  );
}

function Arrow({ up }: { up: boolean }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d={up ? "M12 19V5M6 11l6-6 6 6" : "M12 5v14M6 13l6 6 6-6"} />
    </svg>
  );
}

function Editor({ routine }: { routine: RoutineData }) {
  /** The item whose form is open, by its id. */
  const open = useSignal<string | null>(null);
  const confirming = useSignal(false);
  const active = routines.value.active === routine.id;
  const items = routine.items;
  const full = items.length >= MAX_ITEMS;
  // What each item is for is put the way the plan for a day puts it.
  const details = planFromRoutine(routine, [], 0).map((entry) => entry.detail);
  const setItems = (next: RoutineItem[]) => changeRoutine(routine.id, { items: next });
  const save = (which: RoutineData[], called: string) =>
    download(new Blob([writePack(which)], { type: "application/json" }), packFileName(called));
  const course = courseOf(routines.value, routine.id);
  const add = (kind: RoutineItem["kind"], piece = EXERCISE_PIECES[0].id) => {
    const item = newItem(kind, piece);
    setItems([...items, item]);
    open.value = item.id;
  };
  // A progression begins as four chords that most players know.
  const firstProgression = readBars("G*2,C*2,D*2,G*2");
  const move = (from: number, to: number) => {
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    setItems(next);
  };

  return (
    <div class="column">
      <header class="row">
        <div class="grow">
          <div class="small muted">
            {course === null ? (
              <a class="muted" href={hrefTo("today")}>
                {t("nav.today")}
              </a>
            ) : (
              <a class="muted" id="routine-course" href={hrefTo("course", course.id)}>
                {course.name === "" ? t("course.unnamed") : course.name}
              </a>
            )}{" "}
            / {t("routine.title")}
          </div>
          <h1>{routine.name === "" ? t("routine.unnamed") : routine.name}</h1>
        </div>
        <button type="button" id="routine-export" class="button" onClick={() => save([routine], routine.name)}>
          {t("routine.export")}
        </button>
        <a class="button primary" id="routine-done" href={hrefTo("today")}>
          {t("routine.done")}
        </a>
      </header>

      <section class="card stack" aria-label={t("routine.title")}>
        <label class="field vertical">
          {t("routine.name")}
          <input
            id="routine-name"
            type="text"
            maxLength={120}
            value={routine.name}
            placeholder={t("routine.unnamed")}
            onChange={(event) => changeRoutine(routine.id, { name: event.currentTarget.value.trim() })}
          />
        </label>
        <div class="row">
          <button
            type="button"
            id="routine-active"
            class="button"
            aria-pressed={active}
            onClick={() => planFrom(active ? null : routine.id)}
          >
            {t("routine.planFromThis")}
          </button>
          <span class="small muted grow" style={{ flexBasis: "160px" }}>
            {t(active ? "routine.activeNote" : "routine.inactiveNote")}
          </span>
          {confirming.value ? (
            <>
              <button
                type="button"
                id="routine-remove-yes"
                class="button"
                onClick={() => {
                  removeRoutine(routine.id);
                  location.hash = hrefTo("today");
                }}
              >
                {t("routine.removeYes")}
              </button>
              <button
                type="button"
                class="button"
                onClick={() => {
                  confirming.value = false;
                }}
              >
                {t("routine.removeNo")}
              </button>
            </>
          ) : (
            <button
              type="button"
              id="routine-remove"
              class="button"
              onClick={() => {
                confirming.value = true;
              }}
            >
              {t("routine.remove")}
            </button>
          )}
        </div>
        <LinksField
          id="routine"
          legend={t("routine.lessons")}
          most={MAX_LESSONS}
          references={routine.references}
          onChange={(references) => changeRoutine(routine.id, { references })}
        />
      </section>

      <section class="stack" aria-labelledby="items-title">
        <div class="row spread">
          <h2 id="items-title">{t("routine.items")}</h2>
          <span class="small muted" id="routine-summary">
            {t("routine.summary", {
              count: items.length,
              minutes: items.reduce((sum, item) => sum + item.minutes, 0),
            })}
          </span>
        </div>
        {items.length === 0 && <p class="muted">{t("routine.empty")}</p>}
        <ol class="plain stack">
          {items.map((item, i) => {
            const name = itemName(item);
            const isOpen = open.value === item.id;
            return (
              <li key={item.id} class="card stack">
                <div class="row">
                  <div class="badge" aria-hidden="true">
                    {i + 1}
                  </div>
                  <div class="grow" style={{ flexBasis: "160px" }}>
                    <div style={{ fontSize: "16px", fontWeight: 500 }}>{name}</div>
                    <div class="small muted">
                      {say(details[i])} · {t("today.minutes", { minutes: item.minutes })}
                    </div>
                  </div>
                  <button type="button" class="button square" aria-label={t("routine.moveUp", { name })} disabled={i === 0} onClick={() => move(i, i - 1)}>
                    <Arrow up />
                  </button>
                  <button
                    type="button"
                    class="button square"
                    aria-label={t("routine.moveDown", { name })}
                    disabled={i === items.length - 1}
                    onClick={() => move(i, i + 1)}
                  >
                    <Arrow up={false} />
                  </button>
                  <button
                    type="button"
                    class="button"
                    aria-expanded={isOpen}
                    aria-controls={`item-${item.id}`}
                    aria-label={t("routine.editItem", { name })}
                    onClick={() => {
                      open.value = isOpen ? null : item.id;
                    }}
                  >
                    {t(isOpen ? "routine.close" : "routine.edit")}
                  </button>
                  <button
                    type="button"
                    class="button"
                    aria-label={t("library.removeItem", { name })}
                    onClick={() => setItems(items.filter((one) => one.id !== item.id))}
                  >
                    {t("library.remove")}
                  </button>
                </div>
                {isOpen && (
                  <ItemForm item={item} onChange={(next) => setItems(items.map((one) => (one.id === item.id ? next : one)))} />
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <section class="card stack" aria-labelledby="add-title">
        <h2 id="add-title">{t("routine.add")}</h2>
        <div class="row">
          <button type="button" id="add-piece" class="button" disabled={full} onClick={() => add("piece")}>
            {t("routine.addPiece")}
          </button>
          <button type="button" id="add-changes" class="button" disabled={full} onClick={() => add("changes")}>
            {t("routine.addChanges")}
          </button>
          <button
            type="button"
            id="add-progression"
            class="button"
            disabled={full || firstProgression === undefined}
            onClick={() => firstProgression !== undefined && add("piece", progressionId(firstProgression))}
          >
            {t("progression.title")}
          </button>
          <button type="button" id="add-strum" class="button" disabled={full} onClick={() => add("strum")}>
            {t("strum.title")}
          </button>
          <button type="button" id="add-tuning" class="button" disabled={full} onClick={() => add("tuning")}>
            {t("tuning.title")}
          </button>
          <button type="button" id="add-timed" class="button" disabled={full} onClick={() => add("timed")}>
            {t("routine.addTimed")}
          </button>
          {items.length === 0 && (
            <button
              type="button"
              id="copy-plan"
              class="button"
              onClick={() => setItems(itemsFromPlan(planToday(history.value, Date.now())))}
            >
              {t("routine.copyPlan")}
            </button>
          )}
        </div>
        <p class="small muted">{full ? t("routine.full", { count: MAX_ITEMS }) : t("routine.addNote")}</p>
      </section>

      <GoalsField goals={routine.goals} onChange={(goals) => changeRoutine(routine.id, { goals })} />
    </div>
  );
}

/** Where a routine is put together: what to practise, in what order, for how long. */
export function Routine() {
  const routine = routines.value.routines.find((one) => one.id === route.value.arg);
  if (routine === undefined) {
    return (
      <div class="column">
        <h1>{t("routine.title")}</h1>
        <div class="message" role="alert">
          {t("routine.notFound")}
        </div>
        <div>
          <a class="button" href={hrefTo("today")}>
            {t("timer.back")}
          </a>
        </div>
      </div>
    );
  }
  // Keyed by the routine, so that what is open does not carry over to another.
  return <Editor key={routine.id} routine={routine} />;
}
