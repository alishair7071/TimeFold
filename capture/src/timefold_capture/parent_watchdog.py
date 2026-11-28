"""Exits capture when its parent dies, via stdin end-of-file.

Core spawns capture with stdin as a pipe and never writes to it. When core
exits, cleanly or killed from Task Manager, Windows closes core's end of that
pipe and our read returns b"". That is the signal to shut down. It needs no
polling, no PIDs and no Windows job objects, and it can't be fooled by PID reuse.

(Today's core is Node, which on Windows also puts us in a kill-on-close job
object, so a hard-killed core takes us down instantly. This watchdog is what
makes a normal stop graceful, and it is the only guarantee for a parent that
doesn't use job objects, such as a future Rust core.)

Standalone in a terminal, stdin is the console, so typing does nothing harmful
and Ctrl+Z then Enter sends EOF. Running with `< NUL` exits immediately, by design.
"""

import logging
import os
import threading
from collections.abc import Callable

log = logging.getLogger(__name__)


class ParentWatchdog(threading.Thread):
    def __init__(self, stdin_fd: int, on_parent_gone: Callable[[], None]) -> None:
        # Daemon: a blocking read on stdin must never keep the process alive.
        super().__init__(name="parent-watchdog", daemon=True)
        self._fd = stdin_fd
        self._on_parent_gone = on_parent_gone

    def run(self) -> None:
        try:
            while os.read(self._fd, 4096):
                pass  # Anything written to stdin is ignored; only EOF matters.
            log.info("stdin closed; parent is gone")
        except OSError as error:
            # A broken stdin handle means the same thing as EOF: no parent.
            log.info("stdin unreadable; treating parent as gone", extra={"error": str(error)})
        self._on_parent_gone()
