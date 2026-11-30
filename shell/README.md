# shell

**Owns:** being a Windows app: the window, the tray icon, single-instance behaviour, and the installer.

**May import:** `contracts`. It spawns core and never imports it. It is deliberately thin, and all real logic lives in core.

## What it does

1. Takes the single-instance lock. A second launch focuses the first window instead.
2. Starts core, reads its handshake line (API URL and token), and passes `--data-dir` (`%APPDATA%\TimeFold`) and `--allowed-origin`.
3. Serves the built UI at `app://timefold/` with a strict Content Security Policy.
4. Hands the UI `window.timefold` (connection details, the shortcut and changing it, "Start with Windows", "open Search", hide the window) through the preload script (`contextIsolation` on, `nodeIntegration` off, sandboxed).
5. Registers the global shortcut saved in the settings (**Ctrl+Alt+T** by default): it opens Search, ready to type, or hides the window if it has focus. Esc hides it too. If another app owns the shortcut, the UI shows a warning ([global-hotkey.ts](src/global-hotkey.ts)).
6. Lives in the tray, whose menu can pause recording and reading text ([app-tray.ts](src/app-tray.ts)). Its tooltip says what is going on. Closing the window hides it; **Quit** stops core, which stops capture.

If the shell is killed outright (Task Manager), Windows terminates core and capture with it: Node puts children in a kill-on-close job object. Nothing is orphaned, and the next launch recovers the stale lock. See [ADR 5](../docs/adr/0005-stdin-eof-as-shutdown-signal.md).

## Run standalone

From the repo root, run `pnpm dev:shell`. It runs Electron against the Vite dev server, with core from source.

## Build

From the repo root, run `pnpm build`. It writes the NSIS installer to `release/`. The installer is unsigned, so Windows SmartScreen asks for confirmation ("More info" → "Run anyway").

Installed layout:

```
TimeFold.exe
resources/app.asar                         this folder (bundled)
resources/core/dist/main.js                core, run by Electron's own Node
resources/capture/timefold-capture.exe     capture, with bundled Python
resources/ui/                              built UI
```
