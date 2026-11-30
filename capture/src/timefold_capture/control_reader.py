"""Reads core's control messages from stdin, and exits capture when it ends.

One JSON line per message (CaptureControl). They go on the same queue as
everything else, so the event worker applies them in order with what happens.

END OF FILE means the parent is gone. Core holds the other end of this pipe; when
it exits, cleanly or killed from Task Manager, Windows closes that end and our
read returns b"". That is the signal to shut down. It needs no polling, no PIDs
and no Windows job objects, and it can't be fooled by PID reuse.

(Today's core is Node, which on Windows also puts us in a kill-on-close job
object, so a hard-killed core takes us down instantly. This is what makes a normal
stop graceful, and it is the only guarantee for a parent that doesn't use job
objects, such as a future Rust core.)

Standalone in a terminal (--standalone), stdin is the console: Ctrl+Z then Enter
sends the end of file. Running with `< NUL` exits immediately, by design.
"""

import logging
import os
import threading
from collections.abc import Callable

from pydantic import ValidationError
from timefold_contracts import CaptureControl, ConfigControl

from timefold_capture.raw_signals import ControlReceived, signals

log = logging.getLogger(__name__)

# Far longer than any real message. A line that never ends must not eat memory.
_MAX_LINE_BYTES = 1_000_000


class ControlReader(threading.Thread):
    def __init__(self, stdin_fd: int, on_parent_gone: Callable[[], None]) -> None:
        # Daemon: a blocking read on stdin must never keep the process alive.
        super().__init__(name="control-reader", daemon=True)
        self._fd = stdin_fd
        self._on_parent_gone = on_parent_gone
        self._queue = signals()
        # Set once the first config has arrived, or never will.
        self.configured = threading.Event()

    def run(self) -> None:
        pending = b""
        try:
            while chunk := os.read(self._fd, 4096):
                *lines, pending = (pending + chunk).split(b"\n")
                for line in lines:
                    self._receive(line)
                if len(pending) > _MAX_LINE_BYTES:
                    log.error("discarded an over-long control message")
                    pending = b""
            log.info("stdin closed; parent is gone")
        except OSError as error:
            # A broken stdin handle means the same thing as end of file: no parent.
            log.info("stdin unreadable; treating parent as gone", extra={"error": str(error)})
        self._on_parent_gone()
        self.configured.set()

    def _receive(self, line: bytes) -> None:
        if not line.strip():
            return
        try:
            control = CaptureControl.model_validate_json(line)
        except ValidationError as error:
            # Without the message itself: it names the apps you excluded.
            log.error("ignored an invalid control message", extra={"errors": error.error_count()})
            return
        self._queue.put(ControlReceived(control.root))
        if isinstance(control.root, ConfigControl):
            self.configured.set()
