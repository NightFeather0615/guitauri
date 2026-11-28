/** What the screens that show items of a routine have in common. */
import type { ComponentChildren } from "preact";
import { isDesktopApp } from "../../update";
import { t } from "../i18n";
import { builtIn, nameOf, type Piece } from "../library";
import type { Reference, RoutineItem } from "../routine";
import { files } from "../store";

function findPiece(id: string): Piece | undefined {
  return builtIn(id) ?? files.value.find((piece) => piece.id === id);
}

/** Whether a piece is in the library, and so can be opened. */
export function pieceKnown(id: string): boolean {
  return findPiece(id) !== undefined;
}

/**
 * What a piece of the library is called, or that it is not there, by the
 * name it had if that is known.
 */
export function pieceName(id: string, stored = ""): string {
  const known = findPiece(id);
  if (known !== undefined) {
    return nameOf(known.id, known.name);
  }
  return stored === "" ? t("routine.missingPiece") : t("routine.missingNamed", { name: stored });
}

/** What an item is called: by the player, or after what is practised. */
export function itemName(item: RoutineItem): string {
  if (item.title !== "") {
    return item.title;
  }
  if (item.kind === "piece") {
    return item.choose ? t("plan.anyCheck") : pieceName(item.piece, item.pieceName);
  }
  if (item.kind === "changes") {
    return item.choose ? t("plan.anyChanges") : item.chords.join(" ↔ ");
  }
  if (item.kind === "strum") {
    return t("strum.named", { pattern: item.pattern });
  }
  return item.kind === "tuning" ? t("tuning.title") : t("routine.untitled");
}

/** A length of time as minutes and seconds. */
export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * A link that leads out of the app. The desktop app has no tabs to open it
 * in, so there it is handed to the browser of the system.
 */
export function OutsideLink({
  href,
  class: className,
  children,
}: {
  href: string;
  class?: string;
  children: ComponentChildren;
}) {
  const open = (event: MouseEvent) => {
    if (!isDesktopApp()) {
      return;
    }
    event.preventDefault();
    void import("@tauri-apps/plugin-opener").then(({ openUrl }) => openUrl(href));
  };
  return (
    <a class={className} href={href} target="_blank" rel="noopener noreferrer" onClick={open}>
      {children}
    </a>
  );
}

/** The site a link leads to, to show where it has no label. */
function siteOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * One reference: a link named by its label or else by its site, or plain
 * words for what is not on the web.
 */
export function ReferenceLink({ reference }: { reference: Reference }) {
  const place = reference.at === "" ? null : <span class="num muted">{reference.at}</span>;
  if (reference.url === null) {
    return (
      <span class="ref">
        {reference.label}
        {place}
      </span>
    );
  }
  return (
    <OutsideLink class="ref" href={reference.url}>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14 5h5v5M19 5l-8 8M11 7H6v11h11v-5" />
      </svg>
      {reference.label === "" ? siteOf(reference.url) : reference.label}
      {place}
    </OutsideLink>
  );
}

/** The links kept with an item. */
export function References({ references }: { references: readonly Reference[] }) {
  if (references.length === 0) {
    return null;
  }
  return (
    <ul class="plain refs" aria-label={t("routine.links")}>
      {references.map((reference, i) => (
        <li key={i}>
          <ReferenceLink reference={reference} />
        </li>
      ))}
    </ul>
  );
}
