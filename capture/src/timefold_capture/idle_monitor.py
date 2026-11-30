"""Detects when you stop and start using the keyboard and mouse.

Polls GetLastInputInfo every 5 s on its own thread. There is no Windows event
for "the user went idle", so polling is the standard approach, and once every
5 s costs nothing.

Timestamps are backdated to the moment of the last input. Idle is detected
180-185 s after you stop, but the idle time began when you stopped, so that is
what idle_start records. Same for idle_end: the input that ended the idle
stretch happened up to 5 s before this thread noticed.
"""

import ctypes
import logging
import threading

from timefold_capture import win32_api as w
from timefold_capture.raw_signals import PresenceChanged, now_ms, signals

log = logging.getLogger(__name__)

POLL_SECONDS = 5.0
# Three minutes: reading an article or watching a video is not being away. A real
# absence is still removed in full, because idle_start is dated at the last input.
IDLE_THRESHOLD_MS = 180_000

_TICK_MODULUS = 2**32


def ticks_between(earlier: int, later: int) -> int:
    """Milliseconds from `earlier` to `later`, two GetTickCount readings.

    GetTickCount and LASTINPUTINFO.dwTime are 32-bit counters of milliseconds
    since boot, so they wrap back to 0 every 2**32 ms (about 49.7 days). A
    machine that has been up for 50 days, with input just before the wrap and
    the check just after it, has `later` < `earlier`. Plain subtraction would
    then give a large negative number, and the user would look active forever.
    Subtracting modulo 2**32 (unsigned arithmetic, as C would do with DWORDs)
    gives the true distance, provided it is under 49.7 days, which an idle
    check 5 s apart always is.
    """
    return (later - earlier) % _TICK_MODULUS


def idle_milliseconds() -> int:
    """How long since the last keyboard or mouse input, in this session."""
    info = w.LASTINPUTINFO()
    info.cbSize = ctypes.sizeof(w.LASTINPUTINFO)
    if not w.GetLastInputInfo(ctypes.byref(info)):
        raise ctypes.WinError(ctypes.get_last_error())
    return ticks_between(int(info.dwTime), int(w.GetTickCount()))


class IdleTracker:
    """When idleness begins and ends. Pure: told the time and the input's age."""

    def __init__(self, started_at: int) -> None:
        # Never backdate before this process started: core wrote capture_started
        # just before spawning us, and capture_started closes every pause. An
        # idle_start dated earlier would be cancelled by it.
        self._started_at = started_at
        self._idle = False

    def check(self, now: int, idle_ms: int) -> PresenceChanged | None:
        last_input = max(now - idle_ms, self._started_at)
        if not self._idle and idle_ms >= IDLE_THRESHOLD_MS:
            self._idle = True
            return PresenceChanged(kind="idle_start", ts=last_input)
        if self._idle and idle_ms < IDLE_THRESHOLD_MS:
            self._idle = False
            return PresenceChanged(kind="idle_end", ts=last_input)
        return None


class IdleMonitor(threading.Thread):
    def __init__(self, stop: threading.Event, started_at: int) -> None:
        super().__init__(name="idle-monitor", daemon=True)
        self._stop_requested = stop
        self._tracker = IdleTracker(started_at)
        self._queue = signals()

    def run(self) -> None:
        # Check at once, then every POLL_SECONDS: if capture starts while you
        # are away, the idle stretch should begin now, not 5 s from now.
        while True:
            self._check()
            if self._stop_requested.wait(POLL_SECONDS):
                return

    def _check(self) -> None:
        idle_ms = idle_milliseconds()
        signal = self._tracker.check(now_ms(), idle_ms)
        if signal is not None:
            log.info("idle state changed", extra={"kind": signal.kind, "idle_ms": idle_ms})
            self._queue.put(signal)
