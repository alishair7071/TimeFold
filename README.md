# TimeFold

A Windows desktop app that records a searchable history of what you do on your computer. Everything stays on your machine.

**Phase 5, stage A** (this code): an installable tray app that records which window is in front, when you go idle, lock the screen or sleep the machine, and the text visible on pages you stay on. Home shows accurate per-app time, the Timeline shows any moment of your past, and Search finds a moment by the words that were on screen. Settings decide what is recorded and how long it is kept, recording can be paused, and history can be deleted. **Ctrl+Alt+T** opens Search from anywhere.

## Layers

```
 shell  (Electron)        spawns ──▶  core  (Node, Fastify)  ──spawns──▶  capture  (Python)
   │                                    │  ▲                               │
   │ injects URL + token                │  │ JSON Lines on stdout ─────────┘
   ▼                                    │  │
 ui  (React) ─────── HTTP + token ─────▶│  imports
                                        ▼
                                     storage (SQLite)  ──imports──▶  contracts
```

| Folder                   | What it owns                                 | May import                    |
| ------------------------ | -------------------------------------------- | ----------------------------- |
| [contracts/](contracts/) | Every message format that crosses a boundary | nothing                       |
| [capture/](capture/)     | Watching the foreground window               | contracts (generated Python)  |
| [storage/](storage/)     | The database and its migrations              | contracts                     |
| [core/](core/)           | The HTTP API and the capture process         | contracts, storage            |
| [ui/](ui/)               | What you see                                 | contracts (HTTP to core only) |
| [shell/](shell/)         | Window, tray, installer                      | contracts (spawns core)       |

Nothing imports `ui` or `shell`. `pnpm lint` enforces this ([scripts/check-dependency-rules.ts](scripts/check-dependency-rules.ts)).

Why it's shaped this way: [docs/adr/](docs/adr/).

## Setup

You need Windows 10/11, Node 24+, pnpm 12, and Python 3.12 (with the `py` launcher).

```sh
pnpm install
pnpm py:setup      # creates capture/.venv and contracts/py/.venv
```

## Commands

| Command          | What it does                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------ |
| `pnpm dev`       | Starts core and Vite. Open http://127.0.0.1:5173 in Chrome. Prints a ready-made curl line. |
| `pnpm dev:shell` | Starts the real Electron app against Vite. Don't run it alongside `pnpm dev`.              |
| `pnpm build`     | Builds everything and writes the installer to `shell/release/`.                            |
| `pnpm test`      | Vitest (contracts, storage, core) and pytest (capture).                                    |
| `pnpm lint`      | ESLint, Prettier, dependency rules, generated-file check, ruff.                            |
| `pnpm typecheck` | tsc for every package, plus mypy.                                                          |

## Where things live at runtime

|          | Installed app                    | Development                          |
| -------- | -------------------------------- | ------------------------------------ |
| Database | `%APPDATA%\TimeFold\timefold.db` | `%APPDATA%\TimeFold-dev\timefold.db` |
| Logs     | `%APPDATA%\TimeFold\logs\`       | `%APPDATA%\TimeFold-dev\logs\`       |

The database is ordinary SQLite. You can open it in any SQLite client while the app runs.
