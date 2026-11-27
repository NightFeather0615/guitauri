/**
 * Updates of the desktop app, through Tauri's updater. In a browser there
 * is nothing to update, and none of this is loaded.
 */

/** Whether the page runs inside the desktop app. */
export function isDesktopApp(): boolean {
  return "__TAURI_INTERNALS__" in window;
}

/** The version of the desktop app. */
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
