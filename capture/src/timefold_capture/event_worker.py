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
- TextRead: the text reader's answer. Dropped unless the same page is still in
  front (a read takes a moment, and the text may be another tab's by now), then
  normalised text goes out as a text_snapshot if it is new for that page.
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
    TextSnapshotEvent,
    TitleChangeEvent,
)

from timefold_capture import win32_api as w
from timefold_capture.capture_scheduler import CaptureScheduler, Page
from timefold_capture.event_writer import EventWriter
from timefold_capture.raw_signals import (
    ForegroundChanged,
    PresenceChanged,
    PresenceKind,
    RawSignal,
    TextRead,
    TitleChanged,
    callback_failure_count,
    now_ms,
)
from timefold_capture.text_normaliser import text_hash
from timefold_capture.text_reader_client import TextReaderClient
from timefold_capture.text_reading_switch import TextReadingSwitch
from timefold_capture.title_debouncer import DueTitle, TitleDebouncer
from timefold_capture.unread_apps import is_readable
from timefold_capture.window_resolver import WindowInfo, resolve_window

log = logging.getLogger(__name__)

# Longest wait for a signal before checking for shutdown.
_MAX_WAIT_SECONDS = 0.5

_UWP_FRAME_HOST = "applicationframehost.exe"
_FRAME_RECHECK_MS = 250
_FRAME_RECHECK_FOR_MS = 5_000

# Which pause each of these ends. Pauses overlap (you go idle, then it locks), so
# text is read again only when none is left.
_STARTS_PAUSE: frozenset[PresenceKind] = frozenset({"idle_start", "session_lock", "system_suspend"})
_ENDS_PAUSE: dict[PresenceKind, PresenceKind] = {
    "idle_end": "idle_start",
    "session_unlock": "session_lock",
    "system_resume": "system_suspend",
}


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


@dataclass(frozen=True, slots=True)
class TextCapture:
    reader: TextReaderClient
    switch: TextReadingSwitch


class OutputClosedError(Exception):
    """The reader of our stdout is gone."""


class EventWorker(threading.Thread):
    def __init__(
        self,
        signals: queue.SimpleQueue[RawSignal],
        writer: EventWriter,
        stop: threading.Event,
        on_output_closed: Callable[[], None],
        text: TextCapture,
    ) -> None:
        super().__init__(name="event-worker", daemon=True)
        self._signals = signals
        self._writer = writer
        # Not "_stop": threading.Thread has a private _stop() method that join()
        # calls, and shadowing it breaks join() with a baffling TypeError.
        self._stop_requested = stop
        self._on_output_closed = on_output_closed
        self._titles = TitleDebouncer()
        self._reader = text.reader
        self._reading = text.switch
        self._scheduler = CaptureScheduler()
        self._pauses: set[PresenceKind] = set()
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
                self._read_due_page(now)
        except OutputClosedError:
            self._on_output_closed()

    def _next_signal(self) -> RawSignal | None:
        # Wake for whichever comes first: a signal, a debounce deadline, or the
        # periodic shutdown check.
        timeout = _MAX_WAIT_SECONDS
        deadlines = [self._titles.deadline(), self._scheduler.deadline()]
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
                if kind in _STARTS_PAUSE:
                    self._pauses.add(kind)
                    self._scheduler.pause(now_ms())
                else:
                    self._pauses.discard(_ENDS_PAUSE[kind])
                    foreground = w.GetForegroundWindow()
                    if foreground:
                        self._send_focus(foreground, ts)
            case TextRead():
                self._handle_text(signal)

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
            self._show_page(due.hwnd, info)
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

    def _show_page(self, hwnd: int, info: WindowInfo) -> None:
        if self._pauses or not is_readable(info.app, info.title):
            self._scheduler.pause(now_ms())
        else:
            self._scheduler.show(Page(hwnd=hwnd, pid=info.pid, title=info.title), now_ms())

    def _read_due_page(self, now: int) -> None:
        due = self._scheduler.take_due(now)
        if due is None or self._reading.paused or w.GetForegroundWindow() != due.page.hwnd:
            return
        self._reader.submit(due, ts=now)

    def _handle_text(self, read: TextRead) -> None:
        page = read.page
        if not read.text or self._reading.paused or page != self._scheduler.page:
            return
        if w.GetForegroundWindow() != page.hwnd:
            return
        # The title as it is now, not the settled one: if they differ, the window
        # is already showing something else and the text may be that.
        info = resolve_window(page.hwnd)
        if info is None or info.title != page.title or not is_readable(info.app, info.title):
            return
        digest = text_hash(read.text)
        if not self._scheduler.is_new_text(page, digest):
            return
        self._write(
            CaptureEvent(
                TextSnapshotEvent(
                    v=1,
                    type="text_snapshot",
                    ts=read.ts,
                    pid=page.pid,
                    app=info.app,
                    exe_path=info.exe_path,
                    title=page.title,
                    text=read.text,
                    text_hash=digest,
                    char_count=len(read.text),
                    truncated=read.truncated,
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
        self._show_page(hwnd, resolved)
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
