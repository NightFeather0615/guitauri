import { render } from "preact";
import { piece, refreshDevices } from "./engine";
import { hrefTo, route, startStore, type View } from "./store";
import { Library } from "./views/Library";
import { Practice } from "./views/Practice";
import { Setup } from "./views/Setup";
import { Today } from "./views/Today";
// Numerals and Latin text; Chinese falls back to the fonts of the system,
// so that the app asks nothing of the network.
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/700.css";
import "./app.css";

const ICONS: Record<View, preact.JSX.Element> = {
  today: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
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

const LABELS: Record<View, string> = {
  today: "今日",
  library: "曲庫",
  practice: "練習",
  setup: "設定",
};

function Rail() {
  const current = route.value.view;
  return (
    <nav class="rail" aria-label="主要導覽">
      <div class="brand">Guitauri</div>
      {(Object.keys(LABELS) as View[]).map((view) => (
        <a
          key={view}
          href={hrefTo(view, view === "practice" ? (piece.value?.id ?? "") : "")}
          aria-current={current === view ? "page" : undefined}
        >
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            {ICONS[view]}
          </svg>
          {LABELS[view]}
        </a>
      ))}
    </nav>
  );
}

function App() {
  const view = route.value.view;
  return (
    <div class="shell">
      <Rail />
      <main class="page">
        {view === "today" && <Today />}
        {view === "library" && <Library />}
        {view === "practice" && <Practice />}
        {view === "setup" && <Setup />}
      </main>
    </div>
  );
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
