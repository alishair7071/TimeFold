"""The SetWinEventHook foreground hook and the message pump that drives it.

Threads: this module owns the *pump thread*. It installs the hook, then sits in
GetMessageW forever. The callback runs on that thread, does almost nothing, and
hands work to the resolver thread (focus_worker.py) through a queue.
"""

import ctypes
import logging
import queue
import threading
import time
from ctypes import wintypes
from dataclasses import dataclass

from timefold_capture import win32_api as w

log = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class ForegroundChange:
    """Raw output of the callback: which window, and when. Resolved later."""

    hwnd: int
    ts: int  # epoch milliseconds, UTC


# Queue from the callback to the resolver thread. SimpleQueue.put never blocks
# and never raises, which is exactly what the callback needs.
_changes: queue.SimpleQueue[ForegroundChange] = queue.SimpleQueue()

# Counts callbacks that failed. The callback cannot log (see below), so it bumps
# this and the resolver thread reports it.
_callback_failures = [0]


def _on_win_event(
    _hook: int | None,
    _event: int,
    hwnd: int | None,
    _id_object: int,
    _id_child: int,
    _event_thread: int,
    _event_time_ms: int,
) -> None:
    # WIN32 PITFALL 3: this callback must be fast and must never raise.
    #
    # Fast: it runs on the pump thread. While it runs, the pump isn't pumping,
    # and Windows drops events that queue up behind a slow callback. So: grab the
    # handle and a timestamp, enqueue, return. Title and process lookups happen
    # on the resolver thread.
    #
    # Never raise: an exception escaping a ctypes callback unwinds into Win32
    # code that knows nothing about Python exceptions. That is undefined
    # behaviour. Hence the catch-everything below. Swallowing is deliberate and
    # correct here: there is no caller to propagate to, and even logging could
    # raise. The failure is counted instead.
    #
    # The timestamp is taken here, not from dwmsEventTime, which is
    # milliseconds-since-boot and would need converting.
    try:
        if hwnd:  # NULL foreground happens briefly during some transitions
            _changes.put(ForegroundChange(hwnd=hwnd, ts=time.time_ns() // 1_000_000))
    except BaseException:  # noqa: BLE001
        _callback_failures[0] += 1


# WIN32 PITFALL 2: keep a module-level reference to the WINFUNCTYPE object.
#
# SetWinEventHook receives a raw C function pointer. Python does not know Windows
# is holding it. If this wrapper object were a local variable it would be
# garbage-collected, its trampoline memory freed, and the next foreground change
# would make Windows jump into freed memory. The process dies minutes later,
# seemingly at random. Module scope keeps it alive for the life of the process.
_WIN_EVENT_CALLBACK = w.WINEVENTPROC(_on_win_event)


def pending_changes() -> queue.SimpleQueue[ForegroundChange]:
    return _changes


def callback_failure_count() -> int:
    return _callback_failures[0]


class ForegroundHook(threading.Thread):
    """Installs the hook and pumps messages until stop() is called."""

    def __init__(self) -> None:
        super().__init__(name="foreground-pump", daemon=True)
        self._thread_id: int | None = None
        self._ready = threading.Event()
        self._install_error: str | None = None

    def wait_until_installed(self, timeout: float) -> None:
        """Block until the hook is live. Raises if installation failed or timed out."""
        if not self._ready.wait(timeout):
            raise TimeoutError("foreground hook did not install in time")
        if self._install_error is not None:
            raise OSError(self._install_error)

    def stop(self) -> None:
        """Ask the pump to exit. Safe to call from any thread, more than once."""
        if self._thread_id is not None:
            # WM_QUIT makes GetMessageW return 0, ending the loop in run().
            w.PostThreadMessageW(self._thread_id, w.WM_QUIT, 0, 0)

    def run(self) -> None:
        # The hook must be installed on the same thread that pumps messages:
        # out-of-context callbacks are delivered to the installing thread's queue.
        self._thread_id = int(w.GetCurrentThreadId())
        hook = w.SetWinEventHook(
            w.EVENT_SYSTEM_FOREGROUND,
            w.EVENT_SYSTEM_FOREGROUND,
            None,
            _WIN_EVENT_CALLBACK,
            0,
            0,
            w.WINEVENT_OUTOFCONTEXT,
        )
        if not hook:
            self._install_error = f"SetWinEventHook failed (error {ctypes.get_last_error()})"
            self._ready.set()
            return

        try:
            # Report what is focused right now. Otherwise a freshly started (or
            # restarted) capture would record nothing until the user switches.
            _on_win_event(None, w.EVENT_SYSTEM_FOREGROUND, w.GetForegroundWindow(), 0, 0, 0, 0)
            self._ready.set()
            log.info("foreground hook installed")
            self._pump()
        finally:
            w.UnhookWinEvent(hook)
            log.info("foreground hook removed")

    def _pump(self) -> None:
        # WIN32 PITFALL 1: a message pump is required.
        #
        # With WINEVENT_OUTOFCONTEXT, Windows queues each event for this thread
        # and runs the callback only while the thread is inside a message-
        # retrieval call such as GetMessageW. A thread that installs the hook and
        # then sleeps, or waits on a queue, never receives a single callback, and
        # the hook looks broken.
        msg = wintypes.MSG()
        while True:
            result = w.GetMessageW(ctypes.byref(msg), None, 0, 0)
            if result == 0:  # WM_QUIT
                return
            if result == -1:
                raise ctypes.WinError(ctypes.get_last_error())
            w.TranslateMessage(ctypes.byref(msg))
            w.DispatchMessageW(ctypes.byref(msg))
