import { effect } from "@preact/signals";
import { render } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { isDesktopApp } from "../update";
import { piece, refreshDevices, settings } from "./engine";
import { locale, type MessageKey, resolveLocale, t } from "./i18n";
import { hrefTo, route, startStore, type View } from "./store";
import { Changes } from "./views/Changes";
import { Course, Courses } from "./views/Courses";
import { Library } from "./views/Library";
import { Practice } from "./views/Practice";
import { Routine } from "./views/Routine";
import { Setup } from "./views/Setup";
import { Strum } from "./views/Strum";
import { Timer } from "./views/Timer";
import { TitleBar } from "./views/TitleBar";
import { Today } from "./views/Today";
import { Tuning } from "./views/Tuning";
// Numerals and Latin text; other scripts fall back to the fonts of the
// system, so that the app asks nothing of the network.
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/700.css";
import "./app.css";

/** The screens that the rail leads to. */
type Destination = Exclude<View, "course" | "changes" | "strum" | "tuning" | "routine" | "timer">;

const DESTINATIONS: readonly Destination[] = ["today", "courses", "library", "practice", "setup"];

const ICONS: Record<Destination, preact.JSX.Element> = {
  today: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  courses: (
    <>
      <path d="M4 5.5h6.5a2 2 0 0 1 2 2V20a2 2 0 0 0-2-2H4z" />
      <path d="M20 5.5h-5.5a2 2 0 0 0-2 2V20a2 2 0 0 1 2-2H20z" />
    </>
  ),
  library: <path d="M5 4v16M10 4v16M14.5 5.5l4 14.5" />,
  practice: (
    <>
      <path d="M9 18V5l11-2v13" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="17.5" cy="16" r="2.5" />
    </>
  ),
  setup: (
    <>
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </>
  ),
};

function Rail() {
  // The drills are reached from the library; a routine and the timer of
  // one of its items, from the plan for today.
  const shown = route.value.view;
  const current =
    shown === "changes" || shown === "strum" || shown === "tuning"
      ? "library"
      : shown === "course"
        ? "courses"
        : shown === "routine" || shown === "timer"
          ? "today"
          : shown;
  return (
    <nav class="rail" aria-label={t("nav.label")}>
      {/* In the desktop app the title bar carries the name. */}
      {!isDesktopApp() && (
        <div class="brand">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="Guitauri" width="44" height="44" />
        </div>
      )}
      {DESTINATIONS.map((view) => (
        <a
          key={view}
          href={hrefTo(view, view === "practice" ? (piece.value?.id ?? "") : "")}
          aria-current={current === view ? "page" : undefined}
        >
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            {ICONS[view]}
          </svg>
          {t(`nav.${view}` as MessageKey)}
        </a>
      ))}
    </nav>
  );
}

function App() {
  const { view, arg } = route.value;
  const page = useRef<HTMLElement>(null);
  // The page scrolls on its own, so another screen has to be put at its top.
  useEffect(() => {
    page.current?.scrollTo(0, 0);
  }, [view, arg]);
  return (
    <>
      {isDesktopApp() && <TitleBar />}
      <div class="shell">
        <Rail />
        <main class="page" ref={page}>
          {view === "today" && <Today />}
          {view === "courses" && <Courses />}
          {view === "course" && <Course />}
          {view === "library" && <Library />}
          {view === "practice" && <Practice />}
          {view === "changes" && <Changes />}
          {view === "strum" && <Strum />}
          {view === "tuning" && <Tuning />}
          {view === "routine" && <Routine />}
          {view === "timer" && <Timer />}
          {view === "setup" && <Setup />}
        </main>
      </div>
    </>
  );
}

// The desktop app draws its own title bar, above the rail and the page.
document.documentElement.classList.toggle("desktop", isDesktopApp());

// The interface follows the language that is set, and says so to the page,
// which picks fonts and hyphenation by it.
effect(() => {
  locale.value = resolveLocale(settings.value.language, navigator.languages);
  document.documentElement.lang = locale.value;
});

// A file dropped beside what takes files would be opened in place of the app.
for (const type of ["dragover", "drop"] as const) {
  window.addEventListener(type, (event) => {
    if (!event.defaultPrevented && event.dataTransfer?.types.includes("Files") === true) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "none";
    }
  });
}

const root = document.getElementById("app");
if (root !== null) {
  render(<App />, root);
}
void startStore();
void refreshDevices();
navigator.mediaDevices?.addEventListener("devicechange", () => {
  void refreshDevices();
});
