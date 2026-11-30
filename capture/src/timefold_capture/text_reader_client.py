"""Runs the text reader process and enforces its time limit.

On its own thread, so nothing here can hold up focus and title capture. One
request at a time; a newer one replaces one that hasn't started, because only
the page in front now is worth reading.
"""

import contextlib
import json
import logging
import queue
import subprocess
import sys
import threading
from dataclasses import dataclass
from typing import Any, Literal

from timefold_capture.capture_scheduler import Page, Prime, Read
from timefold_capture.raw_signals import TextRead, signals

log = logging.getLogger(__name__)

READ_TIMEOUT_S = 1.5
# Starting a process and COM; only ever waited for before the first answer.
_START_TIMEOUT_S = 15.0
_POLL_S = 0.5
# A reader that dies at once, every time, is broken. Don't start it in a loop.
_MAX_FAST_FAILURES = 5
_BACKOFF_S = 60.0


def _command() -> list[str]:
    # PyInstaller sets sys.frozen: the program is then its own interpreter.
    if getattr(sys, "frozen", False):
        return [sys.executable, "--read-text"]
    return [sys.executable, "-m", "timefold_capture", "--read-text"]


class ReaderGoneError(Exception):
    """The reader died or didn't answer in time."""


class _Reader:
    """One reader process."""

    def __init__(self, command: list[str]) -> None:
        self._process = subprocess.Popen(
            command,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        self._lines: queue.SimpleQueue[bytes | None] = queue.SimpleQueue()
        threading.Thread(target=self._pump, name="text-reader-output", daemon=True).start()
        self._ready = False
        self._next_id = 0

    def _pump(self) -> None:
        if self._process.stdout is not None:
            for line in self._process.stdout:
                self._lines.put(line)
        self._lines.put(None)  # the process is gone

    def ask(self, op: Literal["prime", "read"], hwnd: int) -> dict[str, Any]:
        if not self._ready:
            self._receive(_START_TIMEOUT_S)
            self._ready = True
        self._next_id += 1
        request = {"id": self._next_id, "op": op, "hwnd": hwnd}
        try:
            if self._process.stdin is None:
                raise ReaderGoneError
            self._process.stdin.write(json.dumps(request).encode("ascii") + b"\n")
            self._process.stdin.flush()
        except OSError as error:
            raise ReaderGoneError from error
        while True:
            answer = self._receive(READ_TIMEOUT_S)
            if answer.get("id") == self._next_id:
                return answer

    def _receive(self, timeout: float) -> dict[str, Any]:
        try:
            line = self._lines.get(timeout=timeout)
        except queue.Empty as error:
            raise ReaderGoneError("timed out") from error
        if line is None:
            raise ReaderGoneError("exited")
        try:
            answer: dict[str, Any] = json.loads(line)
        except ValueError as error:
            raise ReaderGoneError("spoke nonsense") from error
        return answer

    def kill(self) -> None:
        self._process.kill()

    def close(self) -> None:
        """Ask it to exit, by closing its stdin."""
        if self._process.stdin is not None:
            try:
                self._process.stdin.close()
            except OSError:
                self._process.kill()


@dataclass(slots=True)
class _Pending:
    request: Prime | Read
    ts: int


class TextReaderClient(threading.Thread):
    def __init__(self, stop: threading.Event, command: list[str] | None = None) -> None:
        super().__init__(name="text-reader", daemon=True)
        self._stop_requested = stop
        self._command = command if command is not None else _command()
        self._pending: queue.Queue[_Pending] = queue.Queue(maxsize=1)
        self._reader: _Reader | None = None
        self._fast_failures = 0
        self._results = signals()

    def submit(self, request: Prime | Read, ts: int) -> None:
        """Never blocks. The outcome of a Read arrives as a TextRead signal."""
        # Usually nothing is waiting.
        with contextlib.suppress(queue.Empty):
            self._pending.get_nowait()
        self._pending.put_nowait(_Pending(request, ts))

    def run(self) -> None:
        # Started before it is needed: the first read shouldn't wait for it.
        self._reader = self._start_reader()
        try:
            while not self._stop_requested.is_set():
                try:
                    pending = self._pending.get(timeout=_POLL_S)
                except queue.Empty:
                    continue
                self._handle(pending)
        finally:
            if self._reader is not None:
                self._reader.close()

    def _handle(self, pending: _Pending) -> None:
        page = pending.request.page
        op: Literal["prime", "read"] = "read" if isinstance(pending.request, Read) else "prime"
        try:
            if self._reader is None:
                self._reader = self._start_reader()
            if self._reader is None:
                raise ReaderGoneError("could not start")
            answer = self._reader.ask(op, page.hwnd)
            self._fast_failures = 0
        except ReaderGoneError as error:
            log.warning("text reader restarted", extra={"op": op, "reason": str(error)})
            self._restart()
            answer = {"status": "unreadable"}
        if op == "read":
            self._results.put(self._result(page, pending.ts, answer))

    def _result(self, page: Page, ts: int, answer: dict[str, Any]) -> TextRead:
        if answer["status"] != "ok":
            # "Unreadable this time": nothing is stored, and the page is asked
            # again after the usual 40 seconds.
            log.info("page unreadable this time", extra={"hwnd": page.hwnd})
            return TextRead(page=page, ts=ts, text=None, truncated=False)
        return TextRead(page=page, ts=ts, text=answer["text"], truncated=answer["truncated"])

    def _restart(self) -> None:
        if self._reader is not None:
            self._reader.kill()
            self._reader = None
        self._fast_failures += 1
        if self._fast_failures >= _MAX_FAST_FAILURES:
            log.error("text reader keeps failing; pausing it", extra={"seconds": _BACKOFF_S})
            self._stop_requested.wait(_BACKOFF_S)
            self._fast_failures = 0
        if not self._stop_requested.is_set():
            # At once, so it is warm again for the next page.
            self._reader = self._start_reader()

    def _start_reader(self) -> _Reader | None:
        # Never fatal: without a reader, TimeFold still records everything else.
        try:
            return _Reader(self._command)
        except OSError as error:
            log.error("could not start the text reader", extra={"error": str(error)})
            return None
