# ui

**Owns:** what you see. In phase 1 that's one page, Timeline: a list of application switches, plus a recording-status card in the sidebar.

## Design system

- **Tokens** live in [src/index.css](src/index.css) as a Tailwind `@theme`: colours, radii, shadow and type scale from the design reference. Tailwind's default palette is switched off, so only token colours exist (`bg-accent-soft`, `text-ink-secondary`, `bg-app-vscode-soft`).
- **Shared components** live in [src/components/](src/components/): `Card`, `StatCard`, `AppTile`, `Toggle`, `Pill`, `SegmentedControl`, `NavItem`. `StatCard`, `Toggle` and `SegmentedControl` are built but not used yet. They are for the Home and Settings pages in later phases.
- **Font:** Plus Jakarta Sans from `@fontsource`, bundled into `dist/`. Icons come from `lucide-react` at 18px, stroke 2.
- **App names and colours** come from [src/app-identity.ts](src/app-identity.ts). VS Code, Chrome, Slack and Word have their own colours. Other apps show their exe name in grey.

**May import:** `contracts` (types and response validation). All data comes from core over HTTP. It never touches the database or the filesystem.

## Where the connection details come from

The UI reads `window.timefold = { apiBaseUrl, token }`:

- **In Electron**, the preload script puts it there.
- **In a browser** (`pnpm dev`), a dev-only Vite plugin ([dev/inject-dev-bridge.ts](dev/inject-dev-bridge.ts)) injects the same object from core's handshake.

Nothing is hardcoded, and there is no `.env` file.

## Run standalone

From the repo root, `pnpm dev`, then open http://127.0.0.1:5173. The Vite server on its own shows an error, because nothing provides `window.timefold`.

## Build

`pnpm --filter @timefold/ui build` writes `dist/`. The shell serves it at `app://timefold/`.
