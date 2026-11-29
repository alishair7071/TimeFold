"""The WinEvent hooks, the hidden system-events window, and the message pump
that drives all of them.

Threads: this module owns the *pump thread*. It installs two hooks (foreground
changes and title changes), creates the hidden window, then sits in GetMessageW
until stopped. Every callback runs on this thread, does almost nothing, and
hands a raw signal to the event worker (event_worker.py) through the queue.
"""

import ctypes
import logging
import threading
from ctypes import wintypes

from timefold_capture import win32_api as w
from timefold_capture.raw_signals import (
    ForegroundChanged,
    TitleChanged,
    now_ms,
    record_callback_failure,
    signals,
)
from timefold_capture.system_events_window import SystemEventsWindow

log = logging.getLogger(__name__)


def _on_win_event(
    _hook: int | None,
    event: int,
    hwnd: int | None,
    id_object: int,
    id_child: int,
    _event_thread: int,
    _event_time_ms: int,
) -> None:
    # WIN32 PITFALL 3: this callback must be fast and must never raise.
    #
    # Fast: it runs on the pump thread. While it runs, the pump isn't pumping,
    # and Windows drops events that queue up behind a slow callback. So: a few
    # integer comparisons, a timestamp, enqueue, return. Title and process
    # lookups happen on the worker thread.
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
        if not hwnd:  # NULL foreground happens briefly during some transitions
            return
        if event == w.EVENT_SYSTEM_FOREGROUND:
            signals().put(ForegroundChanged(hwnd=hwnd, ts=now_ms()))
        elif (
            # NAMECHANGE fires for every accessible object in every app, many
            # times a second. Filter hard before anything touches the queue:
            # only a window's own title (not a button's or a tab's) ...
            id_object == w.OBJID_WINDOW
            and id_child == w.CHILDID_SELF
            # ... and only the window in front. GetForegroundWindow is a cheap
            # read of a global, not a call into another process.
            and hwnd == w.GetForegroundWindow()
        ):
            signals().put(TitleChanged(hwnd=hwnd, ts=now_ms()))
    except BaseException:  # noqa: BLE001
        record_callback_failure()


# WIN32 PITFALL 2: keep a module-level reference to the WINFUNCTYPE object.
#
# SetWinEventHook receives a raw C function pointer. Python does not know Windows
# is holding it. If this wrapper object were a local variable it would be
# garbage-collected, its trampoline memory freed, and the next event would make
# Windows jump into freed memory. The process dies minutes later, seemingly at
# random. Module scope keeps it alive for the life of the process.
_WIN_EVENT_CALLBACK = w.WINEVENTPROC(_on_win_event)


class EventPump(threading.Thread):
    """Installs the hooks and window, and pumps messages until stop() is called."""

    def __init__(self) -> None:
        super().__init__(name="event-pump", daemon=True)
        self._thread_id: int | None = None
        self._ready = threading.Event()
        self._install_error: str | None = None

    def wait_until_installed(self, timeout: float) -> None:
        """Block until hooks and window are live. Raises if setup failed or timed out."""
        if not self._ready.wait(timeout):
            raise TimeoutError("event pump did not start in time")
        if self._install_error is not None:
            raise OSError(self._install_error)

    def stop(self) -> None:
        """Ask the pump to exit. Safe to call from any thread, more than once."""
        if self._thread_id is not None:
            # WM_QUIT makes GetMessageW return 0, ending the loop in run().
            w.PostThreadMessageW(self._thread_id, w.WM_QUIT, 0, 0)

    def run(self) -> None:
        # Hooks and window must belong to the thread that pumps: out-of-context
        # hook callbacks and window messages are delivered to the creating
        # thread's queue.
        self._thread_id = int(w.GetCurrentThreadId())
        hooks: list[int] = []
        window = SystemEventsWindow()
        try:
            for event in (w.EVENT_SYSTEM_FOREGROUND, w.EVENT_OBJECT_NAMECHANGE):
                hook = w.SetWinEventHook(
                    event, event, None, _WIN_EVENT_CALLBACK, 0, 0, w.WINEVENT_OUTOFCONTEXT
                )
                if not hook:
                    raise OSError(f"SetWinEventHook failed (error {ctypes.get_last_error()})")
                hooks.append(hook)
            window.create()
        except OSError as error:
            self._install_error = str(error)
            self._cleanup(hooks, window)
            self._ready.set()
            return

        try:
            # Report what is focused right now. Otherwise a freshly started (or
            # restarted) capture would record nothing until the user switches.
            _on_win_event(None, w.EVENT_SYSTEM_FOREGROUND, w.GetForegroundWindow(), 0, 0, 0, 0)
            self._ready.set()
            log.info("hooks and system events window installed")
            self._pump()
        finally:
            self._cleanup(hooks, window)

    @staticmethod
    def _cleanup(hooks: list[int], window: SystemEventsWindow) -> None:
        window.destroy()
        for hook in hooks:
            w.UnhookWinEvent(hook)
        log.info("hooks and system events window removed")

    def _pump(self) -> None:
        # WIN32 PITFALL 1: a message pump is required.
        #
        # With WINEVENT_OUTOFCONTEXT, Windows queues each event for this thread
        # and runs the callback only while the thread is inside a message-
        # retrieval call such as GetMessageW. A thread that installs the hook and
        # then sleeps, or waits on a queue, never receives a single callback, and
        # the hook looks broken. The same goes for the hidden window's messages.
        msg = wintypes.MSG()
        while True:
            result = w.GetMessageW(ctypes.byref(msg), None, 0, 0)
            if result == 0:  # WM_QUIT
                return
            if result == -1:
                raise ctypes.WinError(ctypes.get_last_error())
            w.TranslateMessage(ctypes.byref(msg))
            w.DispatchMessageW(ctypes.byref(msg))
