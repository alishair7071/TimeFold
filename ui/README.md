# ui

**Owns:** what you see. In phase 5, stage A:

- **Home**: active time (vs the same time yesterday), apps used and window switches, longest focus, activity by hour or by day over the last seven ([hour-bars.ts](src/hour-bars.ts)), recent sessions that open their own page, top apps. Refreshes every 10 s.
- **Timeline**: one whole local day (00:00 to 24:00), one lane per app, a playhead, the sessions list and a detail panel. The ruler ticks every hour and labels as many as the measured track has room for, 1 to 12 hours apart, by the hour on the clock rather than by counting ticks, so a 23- or 25-hour day still labels even hours ([hour-ticks.ts](src/hour-ticks.ts)). Blocks are merged for display only ([timeline-layout.ts](src/timeline-layout.ts)); the list and playhead use the real sessions. Keys: ← → sessions, Shift+← → days, T for today. Today updates live from core's change stream ([read-stream.ts](src/read-stream.ts)).
- **Timeline, Week**: the same page switched to Week — seven days of hours, Monday first, each square one local hour shaded against the week's busiest ([week-grid.ts](src/week-grid.ts), [WeekView.tsx](src/WeekView.tsx)). Clicking an hour opens it in Day. One rollup request covers the week (169 boundaries, under the 200 allowed) and a summary gives its totals, because rollups know hours, not session counts. ← → move by week there.
- **Search**: two ways in, as tabs. **By text** searches as you type, from the first character, with time and app filters, a preview of the captured text, and "Show in timeline"; an empty box shows the newest moments, so the page is never blank. **By time** asks the clock instead: a day and an instant down to the second gives the session that was open then, and two times give every app and session in between. Both questions are one range query, so core needs no endpoint of its own for them (`moment-range.ts`). Captured text is always rendered as plain text, never as HTML.
- **Settings** ([settings/](src/settings/)): what is recorded, how long it is kept, apps never recorded, the hotkey, deleting history. Anything that deletes asks first.
- **Session** (`#session/<id>`): one session on a page of its own — what it was, when, how long, and all of its text with room to read it. Opened by clicking a session on Home, from the Timeline's detail panel, or from a search result, and by its own address after a reload.
- **Event log** (under "Debug" in the sidebar): every raw event, including idle, lock and restart markers. Useful for checking why a duration came out as it did.
- The sidebar's recording card, which pauses and resumes, and the storage meter.

"Today" is computed here, local midnight to now ([local-time.ts](src/local-time.ts)), and sent to core as UTC. Cards from the design that need later phases (Moments saved, Recent moments, Week views) are left out, not faked.

## Design system

- **Tokens** live in [src/index.css](src/index.css) as a Tailwind `@theme`: colours, radii, shadow and type scale from the design reference. Tailwind's default palette is switched off, so only token colours exist (`bg-accent-soft`, `text-ink-secondary`, `bg-app-vscode-soft`).
- **Shared components** live in [src/components/](src/components/): `Card`, `StatCard`, `AppTile`, `Toggle`, `Pill`, `SegmentedControl`, `NavItem`.- **Font:** Plus Jakarta Sans from `@fontsource`, bundled into `dist/`. Icons come from `lucide-react` at 18px, stroke 2.
- **App names and colours** come from [src/app-identity.ts](src/app-identity.ts). VS Code, Chrome, Slack and Word have their own colours; other apps are grey. **Logos** are each program's own icon, fetched from core ([app-icon-cache.ts](src/app-icon-cache.ts)), with initials where there is none.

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

## Performance testing

`pnpm seed:perf` creates a 50,000-event day (yesterday) and 59 ordinary days in `%APPDATA%\TimeFold-perf`, and `pnpm dev:perf` opens it. The script refuses to touch TimeFold's real data. Run it instead of `pnpm dev`, not next to it.
