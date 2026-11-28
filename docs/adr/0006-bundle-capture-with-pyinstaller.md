# 6. Bundle capture with PyInstaller in phase 1

**Status:** accepted (phase 1); this supersedes "bundling is a phase 9 problem"

## Context

Phase 1 requires that the installer "installs on a clean Windows machine with no developer tools present and works". A clean machine has no Python. Without bundling, the installed app would show a tray icon and record nothing.

## Decision

Build capture into a self-contained exe with PyInstaller in **one-folder** mode, and ship it under `resources/capture/`. Core gets its path through `--capture-bin`. `resolveCapturePath()` in core is the only code that knows dev and packaged runs differ.

## Why one-folder, not one-file

A `--onefile` exe is a launcher that unpacks itself to a temp folder and starts a second, real process. Killing either one in Task Manager orphans the other, which breaks acceptance tests #5 and #6, and every start pays for the unpacking. One-folder is a single process that starts instantly.

## Why it's cheap now

About 30 lines: a `.spec` file and one step in `scripts/build.ts`. Core already received the capture command as data.

## Related: SQLite in the package

`better-sqlite3` 13 ships Node-API prebuilt binaries. Node-API is ABI-stable, so the same `win32-x64.node` loads in both system Node (dev) and Electron's Node (packaged), and no rebuild for Electron is needed.

## Consequences

- Windows Defender occasionally flags unsigned PyInstaller executables. Code signing (a later phase) is the real fix.
- The Rust rewrite replaces this step with `cargo build`. Nothing else changes.
