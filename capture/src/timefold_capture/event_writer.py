"""The only code in capture that touches stdout.

stdout is a protocol, not a log: every line is one JSON CaptureEvent and
nothing else is ever written. A single stray print() would hand core a line it
must reject, which is why ruff bans print() in this package. Diagnostics go to
stderr and the log file (capture_logging.py).
"""

import threading
from typing import BinaryIO

from timefold_contracts import CaptureEvent


class EventWriter:
    def __init__(self, stream: BinaryIO) -> None:
        # Pass sys.stdout.buffer (bytes), not sys.stdout (text). Two reasons:
        # - Encoding: when stdout is a pipe, Windows Python encodes text with the
        #   ANSI code page (cp1252), which can't represent most of the world's
        #   window titles and raises UnicodeEncodeError. We always send UTF-8.
        # - Newlines: text-mode stdout on Windows rewrites "\n" as "\r\n".
        self._stream = stream
        self._lock = threading.Lock()

    def write(self, event: CaptureEvent) -> None:
        # model_dump_json never emits a raw newline: one inside a window title
        # is escaped as \n, so one event is always exactly one line.
        line = event.model_dump_json().encode("utf-8") + b"\n"
        with self._lock:
            self._stream.write(line)
            # Flush after every line. When stdout is a pipe, Python block-buffers
            # it (~8 KB), so events would reach core in bursts minutes late. An
            # explicit flush is used rather than `python -u` because the packaged
            # exe has no interpreter command line to put -u on.
            self._stream.flush()
