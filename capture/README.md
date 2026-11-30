# capture

**Owns:** watching what you do at the machine: which window is in front, title changes, keyboard/mouse inactivity, lock/unlock and sleep/wake. It prints one JSON line per event on stdout, and that is all it does.

## What it emits

| Event | Source | Notes |
|---|---|---|
| `focus` | WinEvent hook, EVENT_SYSTEM_FOREGROUND | Also re-sent after idle_end, unlock and resume. UWP apps are resolved to their real process, not ApplicationFrameHost |
| `title_change` | WinEvent hook, EVENT_OBJECT_NAMECHANGE | Front window only. Debounced: 750 ms quiet, at most 10 s ([title_debouncer.py](src/timefold_capture/title_debouncer.py)) |
| `idle_start` / `idle_end` | GetLastInputInfo every 5 s, 180 s threshold | Timestamped at your last input ([idle_monitor.py](src/timefold_capture/idle_monitor.py)) |
| `session_lock` / `session_unlock` | hidden window, WM_WTSSESSION_CHANGE | Also sent at startup if already locked |
| `system_suspend` / `system_resume` | hidden window, WM_POWERBROADCAST | [system_events_window.py](src/timefold_capture/system_events_window.py) |
| `text_snapshot` | UI Automation, in a separate process | Text visible on a page you stayed on for 5 s ([capture_scheduler.py](src/timefold_capture/capture_scheduler.py)) |

Every source only puts a small signal on one queue ([raw_signals.py](src/timefold_capture/raw_signals.py)). One thread, [event_worker.py](src/timefold_capture/event_worker.py), turns signals into events, so stdout order is the order things happened.

**May import:** the generated Python models in `contracts/py`. It never touches SQLite, HTTP, or Electron.

## Run standalone

```sh
cd capture
.venv\Scripts\python -m timefold_capture --config-dir C:\temp\tf --standalone
```

`--standalone` records without waiting for core's config, so **nothing is excluded, not even password managers**. Switch between windows and watch events scroll by. Logs go to `C:\temp\tf\logs\capture.log`, and warnings also go to stderr. To stop it, press Ctrl+C, or Ctrl+Z then Enter (end of stdin).

## Rules that keep it working

- **stdout is a protocol.** Only `event_writer.py` writes to it. `print()` is banned by ruff.
- **stdin carries core's messages** (`config`, `pause`, `resume`, `refocus`), and its end means "your parent died" ([control_reader.py](src/timefold_capture/control_reader.py)). Nothing is recorded before the first `config`.
- **An excluded app is never named**: not by title, path or process id ([recording_rules.py](src/timefold_capture/recording_rules.py)).
- **The five Win32 pitfalls** (message pump, callback lifetime, never raise in a callback, lookups that fail, message-only windows missing broadcasts) are explained where they occur in [event_pump.py](src/timefold_capture/event_pump.py), [window_resolver.py](src/timefold_capture/window_resolver.py) and [system_events_window.py](src/timefold_capture/system_events_window.py).

## Checks

```sh
pnpm test:py                                              # pytest
pnpm typecheck                                            # includes mypy --strict
tsx ../scripts/run-python-tool.ts capture ruff check .
```

## Reading text

The rule is the docstring of [capture_scheduler.py](src/timefold_capture/capture_scheduler.py): after 5 s on a page, then every 40 s, never the same text twice. [text_reader.py](src/timefold_capture/text_reader.py) reads, as a child process; [text_reader_client.py](src/timefold_capture/text_reader_client.py) kills it after 1.5 s without an answer. What is never read is in [unread_apps.py](src/timefold_capture/unread_apps.py). Why it works this way, and its known gaps: [ADR 9](../docs/adr/0009-reading-text-with-ui-automation.md).

No text is ever logged.

## App icons

`--print-icon <exe>` prints that program's own icon as PNG and exits, with code 3 if it has none ([app_icon.py](src/timefold_capture/app_icon.py)). Core runs it as a separate process, so image data never mixes with the event stream. Nothing is downloaded.

## Packaging

`pnpm build` runs PyInstaller ([timefold-capture.spec](timefold-capture.spec)). That produces `dist/timefold-capture/timefold-capture.exe` with Python bundled, so users need no Python installed.
