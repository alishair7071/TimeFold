# contracts

**Owns:** the shape of every message that crosses a process boundary: capture events, the core handshake, HTTP queries and responses, and the `window.timefold` bridge.

## Event model

- `CaptureEvent` ([capture-event.ts](src/capture-event.ts)): what capture may print. `focus`, `title_change`, and the presence pairs `idle_start/end`, `session_lock/unlock`, `system_suspend/resume`, and `text_snapshot`.
- Core's own events ([core-events.ts](src/core-events.ts)): `capture_started/stopped`, `capture_paused/resumed`, `history_gap_start/end`. Capture can't send them.
- `CaptureControl` ([capture-control.ts](src/capture-control.ts)): what core tells capture on stdin.
- `Settings` ([settings.ts](src/settings.ts)): every setting, its limits and its default.
- `AppRef` ([app-ref.ts](src/app-ref.ts)): an app, or one Windows wouldn't name. An app you excluded is never one: it has no time and no name anywhere.
- `StoredEvent` ([stored-event.ts](src/stored-event.ts)): all of the above as they come back from the database, without `v` and with `id`. Phase 1 focus rows read back with `exe_path: null`.
- `Session`, `SummaryResponse`, `SessionsResponse`: durations, which are derived, never stored. See [ADR 7](../docs/adr/0007-durations-computed-on-read.md).

**May import:** nothing but `zod`. No logic, no config values, no database schema, no HTTP client.

## How it works

Zod schemas in `src/` are the source of truth.

- **TypeScript** packages import them directly and get types from `z.infer`.
- **Python** can't read Zod, so `scripts/generate.ts` turns `CaptureEvent` and `CaptureControl` into JSON Schema (`schema/`) and then into pydantic models (`py/timefold_contracts/`). Both outputs are committed, so capture runs without a build step.

## Changing a schema

```sh
pnpm --filter @timefold/contracts generate          # after editing src/
pnpm --filter @timefold/contracts check:generated   # fails if you forgot (part of pnpm lint)
```

A breaking change means bumping `PROTOCOL_VERSION`. Core rejects lines from a capture speaking a different version, starting with the first line.

## Run standalone

Tests: `pnpm test` (the `contracts` project).
