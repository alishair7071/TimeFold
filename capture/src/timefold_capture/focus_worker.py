"""The resolver thread: raw foreground changes in, contract events out."""

import logging
import queue
import threading
from collections.abc import Callable

from timefold_contracts import CaptureEvent, FocusEvent

from timefold_capture.event_writer import EventWriter
from timefold_capture.foreground_hook import ForegroundChange, callback_failure_count
from timefold_capture.window_resolver import resolve_window

log = logging.getLogger(__name__)

# How often the loop wakes to check for shutdown while no events arrive.
_POLL_SECONDS = 0.5


class FocusWorker(threading.Thread):
    def __init__(
        self,
        changes: queue.SimpleQueue[ForegroundChange],
        writer: EventWriter,
        stop: threading.Event,
        on_output_closed: Callable[[], None],
    ) -> None:
        super().__init__(name="focus-worker", daemon=True)
        self._changes = changes
        self._writer = writer
        # Not "_stop": threading.Thread has a private _stop() method that join()
        # calls, and shadowing it breaks join() with a baffling TypeError.
        self._stop_requested = stop
        self._on_output_closed = on_output_closed
        self._last_hwnd: int | None = None
        self._reported_failures = 0

    def run(self) -> None:
        while not self._stop_requested.is_set():
            try:
                change = self._changes.get(timeout=_POLL_SECONDS)
            except queue.Empty:
                continue
            self._report_callback_failures()

            # Windows sometimes fires EVENT_SYSTEM_FOREGROUND twice for one
            # switch. The same window twice in a row is not a new switch.
            if change.hwnd == self._last_hwnd:
                continue
            self._last_hwnd = change.hwnd

            info = resolve_window(change.hwnd)
            if info is None:
                log.debug("window vanished before it could be resolved")
                continue

            event = CaptureEvent(
                FocusEvent(
                    v=1, type="focus", ts=change.ts, pid=info.pid, app=info.app, title=info.title
                )
            )
            try:
                self._writer.write(event)
            except (BrokenPipeError, OSError) as error:
                # The reader of our stdout is gone. Nothing more can be
                # delivered, so this is a shutdown, not an error to survive.
                log.info("stdout closed; stopping", extra={"error": str(error)})
                self._on_output_closed()
                return

    def _report_callback_failures(self) -> None:
        failures = callback_failure_count()
        if failures > self._reported_failures:
            log.error(
                "hook callback raised",
                extra={"new_failures": failures - self._reported_failures},
            )
            self._reported_failures = failures
