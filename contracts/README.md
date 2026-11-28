# contracts

**Owns:** the shape of every message that crosses a process boundary: capture events, the core handshake, HTTP responses, and the `window.timefold` bridge.

**May import:** nothing but `zod`. No logic, no config values, no database schema, no HTTP client.

## How it works

Zod schemas in `src/` are the source of truth.

- **TypeScript** packages import them directly and get types from `z.infer`.
- **Python** can't read Zod, so `scripts/generate.ts` turns `CaptureEvent` into JSON Schema (`schema/`) and then into pydantic models (`py/timefold_contracts/`). Both outputs are committed, so capture runs without a build step.

## Changing a schema

```sh
pnpm --filter @timefold/contracts generate          # after editing src/
pnpm --filter @timefold/contracts check:generated   # fails if you forgot (part of pnpm lint)
```

A breaking change means bumping `PROTOCOL_VERSION`. Core rejects lines from a capture speaking a different version, starting with the first line.

## Run standalone

Tests: `pnpm test` (the `contracts` project).
