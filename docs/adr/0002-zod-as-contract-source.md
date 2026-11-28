# 2. Zod as the contract source of truth

**Status:** accepted (phase 1)

## Context

Data crosses three process boundaries in three languages: Python capture to Node core, core to the shell's handshake parser, and core to the React UI. Capture will later be rewritten in Rust. Each boundary needs one definition both sides agree on, plus runtime validation, because the other side is a separate program that can be the wrong version.

## Decision

Write every message schema in Zod, in `contracts/src`. TypeScript gets types through `z.infer`. For other languages, generate JSON Schema from Zod (`z.toJSONSchema`), then generate language models from that: pydantic for Python today, Rust types later. Commit the generated files, and fail lint if they're stale.

## Why

- **Most consumers are TypeScript.** Zod gives them types and a runtime validator from one declaration, with no codegen step on the TS side.
- **JSON Schema is the neutral middle.** Every language has a generator for it, so the Rust rewrite adds a generator and doesn't change the contracts.
- **Committed outputs keep capture build-free.** You can run `python -m timefold_capture` right after cloning.

## Alternatives considered

- **JSON Schema written by hand as the source:** neutral, but verbose, and TS types would need their own codegen.
- **Protobuf:** good tooling, but binary framing would make the stdout stream unreadable when debugging, and it's overkill for line-oriented JSON.

## Consequences

- Python models are only as expressive as JSON Schema. Zod refinements that can't be expressed in JSON Schema won't reach Python. Keep contract schemas to plain shapes.
- Changing a contract is a two-step edit: Zod, then `generate`. `check:generated` catches a forgotten second step.
