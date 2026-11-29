"""The event worker thread: raw signals in, contract events out.

The only thread that resolves windows and the only one that writes events, so
stdout order is the order signals arrived.

What it does with each signal:
- ForegroundChanged: resolve the window, send a focus event.
- TitleChanged: feed the debouncer. When a burst is due, re-read the title and
  send a title_change, unless the window is no longer in front or the title
  ended up unchanged. If the window now resolves to a different process (a
  UWP app finished loading inside ApplicationFrameHost), send a focus event
  instead, because the app changed, not just the title.
- A focus that resolved to ApplicationFrameHost.exe: a UWP app (Calculator,
  Settings) whose own window hasn't appeared inside the frame yet. Often the
  frame's title is already final ("Calculator"), so no title change will come
  to trigger a fix. Instead, the window is re-resolved every 250 ms for up to
  5 s, and once the real app shows up a corrected focus is sent with the
  ORIGINAL timestamp, so the frame host is credited with no time at all.
- PresenceChanged: send it as-is. After idle_end, session_unlock and
  system_resume, also re-send focus for whatever window is in front, with the
  same timestamp. Durations only resume from a focus event (see storage's
  session-queries.ts), so this makes "which window you came back to" explicit.
"""

import logging
import queue
import threading
from collections.abc import Callable
from dataclasses import dataclass

from timefold_contracts import (
    CaptureEvent,
    FocusEvent,
    IdleEndEvent,
    IdleStartEvent,
    SessionLockEvent,
    SessionUnlockEvent,
    SystemResumeEvent,
    SystemSuspendEvent,
    TitleChangeEvent,
)

from timefold_capture import win32_api as w
from timefold_capture.event_writer import EventWriter
from timefold_capture.raw_signals import (
    ForegroundChanged,
    PresenceChanged,
    PresenceKind,
    RawSignal,
    TitleChanged,
    callback_failure_count,
    now_ms,
)
from timefold_capture.title_debouncer import DueTitle, TitleDebouncer
from timefold_capture.window_resolver import WindowInfo, resolve_window

log = logging.getLogger(__name__)

# Longest wait for a signal before checking for shutdown.
_MAX_WAIT_SECONDS = 0.5

_UWP_FRAME_HOST = "applicationframehost.exe"
_FRAME_RECHECK_MS = 250
_FRAME_RECHECK_FOR_MS = 5_000

_RESUMES_FOCUS: frozenset[PresenceKind] = frozenset({"idle_end", "session_unlock", "system_resume"})


def _presence_event(kind: PresenceKind, ts: int) -> CaptureEvent:
    match kind:
        case "idle_start":
            return CaptureEvent(IdleStartEvent(v=1, type=kind, ts=ts))
        case "idle_end":
            return CaptureEvent(IdleEndEvent(v=1, type=kind, ts=ts))
        case "session_lock":
            return CaptureEvent(SessionLockEvent(v=1, type=kind, ts=ts))
        case "session_unlock":
            return CaptureEvent(SessionUnlockEvent(v=1, type=kind, ts=ts))
        case "system_suspend":
            return CaptureEvent(SystemSuspendEvent(v=1, type=kind, ts=ts))
        case "system_resume":
            return CaptureEvent(SystemResumeEvent(v=1, type=kind, ts=ts))


@dataclass(slots=True)
class _FrameWatch:
    """A focused UWP frame whose app process isn't known yet."""

    hwnd: int
    focus_ts: int
    give_up_at: int
    next_check_at: int


class OutputClosedError(Exception):
    """The reader of our stdout is gone."""


class EventWorker(threading.Thread):
    def __init__(
        self,
        signals: queue.SimpleQueue[RawSignal],
        writer: EventWriter,
        stop: threading.Event,
        on_output_closed: Callable[[], None],
    ) -> None:
        super().__init__(name="event-worker", daemon=True)
        self._signals = signals
        self._writer = writer
        # Not "_stop": threading.Thread has a private _stop() method that join()
        # calls, and shadowing it breaks join() with a baffling TypeError.
        self._stop_requested = stop
        self._on_output_closed = on_output_closed
        self._titles = TitleDebouncer()
        self._last_hwnd: int | None = None
        # (pid, exe_path) of the last focus event, to notice a UWP app replacing
        # its frame host under the same window handle.
        self._last_identity: tuple[int, str | None] | None = None
        self._frame_watch: _FrameWatch | None = None
        self._reported_failures = 0

    def run(self) -> None:
        try:
            while not self._stop_requested.is_set():
                signal = self._next_signal()
                if signal is not None:
                    self._report_callback_failures()
                    self._handle(signal)
                now = now_ms()
                due = self._titles.take_due(now)
                if due is not None:
                    self._handle_due_title(due)
                self._recheck_frame(now)
        except OutputClosedError:
            self._on_output_closed()

    def _next_signal(self) -> RawSignal | None:
        # Wake for whichever comes first: a signal, a debounce deadline, or the
        # periodic shutdown check.
        timeout = _MAX_WAIT_SECONDS
        deadlines = [self._titles.deadline()]
        if self._frame_watch is not None:
            deadlines.append(self._frame_watch.next_check_at)
        now = now_ms()
        for deadline in deadlines:
            if deadline is not None:
                timeout = min(timeout, max(0.0, (deadline - now) / 1000))
        try:
            return self._signals.get(timeout=timeout)
        except queue.Empty:
            return None

    def _handle(self, signal: RawSignal) -> None:
        match signal:
            case ForegroundChanged(hwnd=hwnd, ts=ts):
                # Windows sometimes fires EVENT_SYSTEM_FOREGROUND twice for one
                # switch. The same window twice in a row is not a new switch.
                if hwnd != self._last_hwnd:
                    self._send_focus(hwnd, ts)
            case TitleChanged(hwnd=hwnd, ts=ts):
                self._titles.changed(hwnd, ts)
            case PresenceChanged(kind=kind, ts=ts):
                self._write(_presence_event(kind, ts))
                if kind in _RESUMES_FOCUS:
                    foreground = w.GetForegroundWindow()
                    if foreground:
                        self._send_focus(foreground, ts)

    def _handle_due_title(self, due: DueTitle) -> None:
        if due.hwnd != w.GetForegroundWindow():
            return  # switched away meanwhile; the focus event already covered it
        info = resolve_window(due.hwnd)
        if info is None:
            return
        if (info.pid, info.exe_path) != self._last_identity:
            self._send_focus(due.hwnd, due.ts, info)
            return
        if self._titles.accept(info.title):
            self._write(
                CaptureEvent(
                    TitleChangeEvent(
                        v=1,
                        type="title_change",
                        ts=due.ts,
                        pid=info.pid,
                        app=info.app,
                        exe_path=info.exe_path,
                        title=info.title,
                    )
                )
            )

    def _recheck_frame(self, now: int) -> None:
        watch = self._frame_watch
        if watch is None or now < watch.next_check_at:
            return
        if now >= watch.give_up_at or w.GetForegroundWindow() != watch.hwnd:
            self._frame_watch = None
            return
        info = resolve_window(watch.hwnd)
        if info is not None and (info.pid, info.exe_path) != self._last_identity:
            self._send_focus(watch.hwnd, watch.focus_ts, info)
        else:
            watch.next_check_at = now + _FRAME_RECHECK_MS

    def _send_focus(self, hwnd: int, ts: int, info: WindowInfo | None = None) -> None:
        resolved = info if info is not None else resolve_window(hwnd)
        if resolved is None:
            log.debug("window vanished before it could be resolved")
            return
        is_bare_frame = resolved.app is not None and resolved.app.lower() == _UWP_FRAME_HOST
        now = now_ms()
        self._frame_watch = (
            _FrameWatch(
                hwnd=hwnd,
                focus_ts=ts,
                give_up_at=now + _FRAME_RECHECK_FOR_MS,
                next_check_at=now + _FRAME_RECHECK_MS,
            )
            if is_bare_frame
            else None
        )
        self._last_hwnd = hwnd
        self._last_identity = (resolved.pid, resolved.exe_path)
        self._titles.focus(hwnd, resolved.title)
        self._write(
            CaptureEvent(
                FocusEvent(
                    v=1,
                    type="focus",
                    ts=ts,
                    pid=resolved.pid,
                    app=resolved.app,
                    exe_path=resolved.exe_path,
                    title=resolved.title,
                )
            )
        )

    def _write(self, event: CaptureEvent) -> None:
        try:
            self._writer.write(event)
        except (BrokenPipeError, OSError) as error:
            # The reader of our stdout is gone. Nothing more can be delivered,
            # so this is a shutdown, not an error to survive.
            log.info("stdout closed; stopping", extra={"error": str(error)})
            raise OutputClosedError from error

    def _report_callback_failures(self) -> None:
        failures = callback_failure_count()
        if failures > self._reported_failures:
            log.error(
                "a Win32 callback raised",
                extra={"new_failures": failures - self._reported_failures},
            )
            self._reported_failures = failures
