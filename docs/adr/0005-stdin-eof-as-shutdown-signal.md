# 5. stdin end-of-file is the shutdown signal

**Status:** accepted (phase 1). Since phase 5, core also writes control messages to capture's stdin ([ADR 12](0012-settings-and-the-control-channel.md)). What its end means is unchanged.

## Context

There are three processes in a chain: shell → core → capture. Two things must always hold:

1. **Clean shutdown on quit.** Core must stop capture and close the database properly.
2. **No orphans.** If Electron is killed from Task Manager, core and capture must not keep running invisibly.

The usual answer, sending SIGTERM and handling it, doesn't work on Windows. Node's `child.kill()` there calls `TerminateProcess`, which ends the process immediately, and no handler runs.

## Decision

Each parent spawns its child with stdin as a pipe and never writes to it. The child treats end-of-file on stdin as "shut down now".

- **Quit:** the shell closes core's stdin. Core stops capture by closing capture's stdin, closes the database, and exits. Each parent hard-kills its child only after a timeout.
- **Parent killed:** the OS closes a dead process's pipe handles, so the child sees EOF just as if it were asked to stop.

## What testing showed on Windows

When the parent is a Node or Electron process, a hard kill never gets as far as EOF handling. On Windows, Node's libuv puts every child it spawns into a job object marked _kill on close_. When the parent dies, Windows terminates all its children at once. That means:

- **Orphans are impossible** with today's Node-based shell and core. The OS enforces it.
- **Hard kills are not graceful.** Core gets no chance to checkpoint the WAL or remove `core.lock`. That's acceptable: WAL-mode SQLite is crash-safe, and the next core start detects the lock's dead PID and replaces it.
- **stdin EOF is still what makes normal quit graceful**, and it is the only orphan guarantee for a parent that doesn't use job objects. Rust's `std::process` doesn't, so a Tauri shell or a Rust core will rely on this mechanism alone.

## Why

- One mechanism covers both requirements.
- It works identically on Windows and elsewhere, and needs no PIDs, polling or Windows job objects.
- It can't be fooled by PID reuse.

## Consequences

- Children must keep reading stdin (core: `process.stdin.resume()`; capture: a watchdog thread).
- Run standalone in a terminal, stdin is the console, so you stop with Ctrl+C. In capture, Ctrl+Z then Enter also works.
- SIGINT and SIGTERM handlers stay, as a convenience for terminal use.
