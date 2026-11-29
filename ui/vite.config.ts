import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { injectDevBridge } from "./dev/inject-dev-bridge";

export default defineConfig({
  plugins: [react(), tailwindcss(), injectDevBridge()],
  // Host and port come from the command line (scripts/dev.ts, dev-shell.ts),
  // which also tells core which origin to allow. Keeping them in one place
  // means the CORS allowlist and the dev server can't drift apart.
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // Never inline small files as data: URLs. Vite's default does it to fonts
    // under 4 KB, and the shell's CSP rightly refuses fonts from data:.
    assetsInlineLimit: 0,
  },
});
