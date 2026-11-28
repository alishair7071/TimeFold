# 3. A local HTTP API between core and the UI

**Status:** accepted (phase 1)

## Context

The usual Electron pattern is for the renderer to call the main process over IPC. But we want to be able to replace the shell (Electron → Tauri) and develop the UI in a normal browser, and later an Android client may want the same data.

## Decision

Core is a headless Node service with an HTTP API under `/v1`, bound to `127.0.0.1` on an OS-chosen port. The UI is a plain web app that only speaks HTTP to it. The shell is a thin launcher that hands the UI the URL and token.

## Security

Anything on the machine can reach `127.0.0.1`, so the API is guarded:

1. **Bearer token**: 256 random bits, new every launch, held only in memory and passed to the UI by the launcher.
2. **Host check**: the `Host` header must equal the exact address core bound to. This defeats DNS rebinding, where a web page points its own domain at 127.0.0.1.
3. **Origin allowlist**: browsers send `Origin` on cross-origin requests. Core accepts only the UI's own origin (`app://timefold` packaged, the Vite URL in dev) and sends CORS headers for it alone. curl sends no Origin and is unaffected.

The phase-1 spec said "reject any Origin". That would block the UI itself, since every browser request from the UI to core is cross-origin. The allowlist plus the Host check gives the same protection.

## Consequences

- The UI runs in Chrome with real devtools (`pnpm dev`), and Electron is only needed to test packaging.
- Replacing Electron with Tauri touches `shell/` only.
- HTTP costs a little more per call than IPC. That doesn't matter at this volume.
