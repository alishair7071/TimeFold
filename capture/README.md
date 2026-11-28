# capture

**Owns:** watching the foreground window. It prints one JSON line per application switch on stdout, and that is all it does.

**May import:** the generated Python models in `contracts/py`. It never touches SQLite, HTTP, or Electron.

## Run standalone

```sh
cd capture
.venv\Scripts\python -m timefold_capture --config-dir C:\temp\tf
```

Switch between windows and watch events scroll by. Logs go to `C:\temp\tf\logs\capture.log`, and warnings also go to stderr. To stop it, press Ctrl+C, or Ctrl+Z then Enter (end of stdin).

## Rules that keep it working

- **stdout is a protocol.** Only `event_writer.py` writes to it. `print()` is banned by ruff.
- **stdin end-of-file means "your parent died".** That's how capture never outlives core ([parent_watchdog.py](src/timefold_capture/parent_watchdog.py)).
- **The four Win32 pitfalls** (message pump, callback lifetime, never raise in the callback, lookups that fail) are explained where they occur in [foreground_hook.py](src/timefold_capture/foreground_hook.py) and [window_resolver.py](src/timefold_capture/window_resolver.py).

## Checks

```sh
pnpm test:py                                              # pytest
pnpm typecheck                                            # includes mypy --strict
tsx ../scripts/run-python-tool.ts capture ruff check .
```

## Packaging

`pnpm build` runs PyInstaller ([timefold-capture.spec](timefold-capture.spec)). That produces `dist/timefold-capture/timefold-capture.exe` with Python bundled, so users need no Python installed.
