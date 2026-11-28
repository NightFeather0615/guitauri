import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { t } from "../i18n";

/** The window of the desktop app. In a browser none of this is loaded. */
async function appWindow() {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow();
}

/**
 * The title bar of the desktop app, which the window leaves to the page to
 * draw: the name, room to drag the window by, and the three buttons a window
 * has. Dragging and the double click that maximizes come from the attribute
 * that marks the room to drag by.
 */
export function TitleBar() {
  const maximized = useSignal(false);
  useEffect(() => {
    let gone = false;
    let stop = () => {};
    void appWindow().then(async (shown) => {
      const read = async () => {
        maximized.value = await shown.isMaximized();
      };
      await read();
      const unlisten = await shown.onResized(() => void read());
      if (gone) {
        unlisten();
      } else {
        stop = unlisten;
      }
    });
    return () => {
      gone = true;
      stop();
    };
  }, []);
  const act = (what: "minimize" | "toggleMaximize" | "close") => () => void appWindow().then((shown) => shown[what]());
  return (
    <div class="titlebar" data-tauri-drag-region>
      <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width="18" height="18" />
      <span class="grow">Guitauri</span>
      <button type="button" id="window-minimize" aria-label={t("window.minimize")} onClick={act("minimize")}>
        <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor">
          <path d="M0 5h10" />
        </svg>
      </button>
      <button
        type="button"
        id="window-maximize"
        aria-label={t(maximized.value ? "window.restore" : "window.maximize")}
        onClick={act("toggleMaximize")}
      >
        <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor">
          {maximized.value ? <path d="M2.5 2.5v-2h7v7h-2M0.5 2.5h7v7h-7z" /> : <path d="M0.5 0.5h9v9h-9z" />}
        </svg>
      </button>
      <button type="button" id="window-close" class="close" aria-label={t("window.close")} onClick={act("close")}>
        <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor">
          <path d="M0 0l10 10M10 0L0 10" />
        </svg>
      </button>
    </div>
  );
}
