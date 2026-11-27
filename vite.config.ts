import { alphaTab } from "@coderline/alphatab-vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { defineConfig } from "vite";

// Browsers only allow microphone access on localhost or HTTPS. The "lan" mode
// serves over HTTPS with a self-signed certificate, so that a phone or another
// computer on the same network or tailnet can open the page. It also accepts
// any host name, since those devices reach this one under a name of their own.
export default defineConfig(({ mode }) => ({
  plugins: [alphaTab(), ...(mode === "lan" ? [basicSsl()] : [])],
  server: {
    ...(mode === "lan" ? { allowedHosts: true as const } : {}),
    // The Rust build writes thousands of files there.
    watch: { ignored: ["**/src-tauri/**"] },
  },
}));
