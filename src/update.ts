/**
 * Updates of the desktop app, through Tauri's updater. In a browser there
 * is nothing to update, and none of this is loaded. The app on a phone or
 * tablet does not update itself: a newer one is installed over it.
 */

/** Whether the page runs inside the app, on a desk or in the hand, and not in a browser. */
export function isApp(): boolean {
  return "__TAURI_INTERNALS__" in window;
}

/** Whether the page runs inside the desktop app: the one with a window of its own, which updates itself. */
export function isDesktopApp(): boolean {
  return isApp() && !/Android|iPhone|iPad/i.test(navigator.userAgent);
}

/** Where every version of the app can be had. */
export const RELEASES = "https://github.com/NightFeather0615/guitauri/releases";

/** The version of the app. */
export async function appVersion(): Promise<string> {
  const { getVersion } = await import("@tauri-apps/api/app");
  return getVersion();
}

/** A newer version that can be installed. */
export interface AvailableUpdate {
  version: string;
  /**
   * Downloads and installs it, then starts the new version. `onProgress`
   * gets the share downloaded so far, or null while the size is unknown.
   */
  install(onProgress: (share: number | null) => void): Promise<void>;
}

/** Asks the release server for a newer version; null when there is none. */
export async function findUpdate(): Promise<AvailableUpdate | null> {
  const { check } = await import("@tauri-apps/plugin-updater");
  const found = await check();
  if (found === null) {
    return null;
  }
  return {
    version: found.version,
    async install(onProgress) {
      let total: number | null = null;
      let received = 0;
      onProgress(null);
      await found.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? null;
        } else if (event.event === "Progress") {
          received += event.data.chunkLength;
          onProgress(total === null ? null : received / total);
        }
      });
      // On Windows the installer has closed the app by now and starts the
      // new one itself; elsewhere the app has to restart on its own.
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    },
  };
}
