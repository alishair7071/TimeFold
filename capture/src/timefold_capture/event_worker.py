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
  Settings) whose own window hasn't appeared inside the frame yet. It is HELD, and
  the window re-resolved every 250 ms for up to 5 s: which app it is decides
  whether it may be recorded at all, and the frame's title ("Calculator") already
  says. Then it goes out with its ORIGINAL timestamp, so the frame host is
  credited with no time. If it was never resolved, it goes out without the title.
- TextRead: the text reader's answer. Dropped unless the same page is still in
  front (a read takes a moment, and the text may be another tab's by now), then
  normalised text goes out as a text_snapshot if it is new for that page.
- PresenceChanged: send it as-is. After idle_end, session_unlock and
  system_resume, also re-send focus for whatever window is in front, with the
  same timestamp. Durations only resume from a focus event (see storage's
  session-queries.ts), so this makes "which window you came back to" explicit.
- ControlReceived: core said what to record. A new config applies at once; if it
  changes whether the app in front is private, its focus is sent again. During a
  pause nothing is written. What happens meanwhile (idle, locked, asleep) is
  remembered, and whatever still applies is said again at the resume, because
  capture_resumed ends all pauses.
"""

import logging
import queue
import threading
from collections.abc import Callable
from dataclasses import dataclass
from typing import assert_never

from timefold_contracts import (
    CaptureEvent,
    ConfigControl,
    FocusEvent,
    IdleEndEvent,
    IdleStartEvent,
    PauseControl,
    RefocusControl,
    ResumeControl,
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
    ControlReceived,
    ForegroundChanged,
    PresenceChanged,
    PresenceKind,
    RawSignal,
    TextRead,
    TitleChanged,
    callback_failure_count,
    now_ms,
)
from timefold_capture.recording_rules import RecordingRules
from timefold_capture.text_normaliser import text_hash
from timefold_capture.text_reader_client import TextReaderClient
from timefold_capture.title_debouncer import DueTitle, TitleDebouncer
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
class _HeldFocus:
    """A focused UWP frame whose app process isn't known yet. Not written so far."""

    hwnd: int
    ts: int
    frame: WindowInfo
    give_up_at: int
    next_check_at: int


def _is_bare_frame(info: WindowInfo) -> bool:
    return info.app is not None and info.app.lower() == _UWP_FRAME_HOST


class OutputClosedError(Exception):
    """The reader of our stdout is gone."""


class EventWorker(threading.Thread):
    def __init__(
        self,
        signals: queue.SimpleQueue[RawSignal],
        writer: EventWriter,
        stop: threading.Event,
        on_output_closed: Callable[[], None],
        reader: TextReaderClient,
    ) -> None:
        super().__init__(name="event-worker", daemon=True)
        self._signals = signals
        self._writer = writer
        # Not "_stop": threading.Thread has a private _stop() method that join()
        # calls, and shadowing it breaks join() with a baffling TypeError.
        self._stop_requested = stop
        self._on_output_closed = on_output_closed
        self._titles = TitleDebouncer()
        self._reader = reader
        self._rules = RecordingRules()
        self._scheduler = CaptureScheduler()
        self._pauses: set[PresenceKind] = set()
        # You paused recording.
        self._paused = False
        # Nothing is dated earlier than this: core's time of the resume, or of the
        # deletion, that the event comes after.
        self._not_before = 0
        self._last_hwnd: int | None = None
        # (pid, exe_path) of the last focus event, to notice a UWP app replacing
        # its frame host under the same window handle.
        self._last_identity: tuple[int, str | None] | None = None
        self._held: _HeldFocus | None = None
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
        if self._held is not None:
            deadlines.append(self._held.next_check_at)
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
                if hwnd != self._last_hwnd and not self._paused:
                    self._release_held()
                    self._send_focus(hwnd, ts)
            case TitleChanged(hwnd=hwnd, ts=ts):
                self._titles.changed(hwnd, ts)
            case PresenceChanged(kind=kind, ts=ts):
                self._handle_presence(kind, ts)
            case TextRead():
                self._handle_text(signal)
            case ControlReceived(control=control):
                self._handle_control(control)
            case _:
                assert_never(signal)

    def _handle_presence(self, kind: PresenceKind, ts: int) -> None:
        if kind in ("session_lock", "session_unlock") and not self._rules.pause_on_lock:
            # Time runs on until you are idle. The lock screen is a window like any.
            return
        if kind in _STARTS_PAUSE:
            self._pauses.add(kind)
            self._scheduler.pause(now_ms())
        else:
            self._pauses.discard(_ENDS_PAUSE[kind])
        if self._paused:
            return
        self._release_held()
        self._write(_presence_event(kind, ts))
        if kind not in _STARTS_PAUSE:
            self._refocus(ts)

    def _handle_control(
        self, control: ConfigControl | PauseControl | ResumeControl | RefocusControl
    ) -> None:
        match control:
            case ConfigControl():
                self._configure(control)
            case PauseControl():
                self._release_held()
                self._paused = True
                self._scheduler.pause(now_ms())
            case ResumeControl(ts=ts):
                self._paused = False
                self._restate(ts)
            case RefocusControl(ts=ts):
                self._restate(ts)
            case _:
                assert_never(control)

    def _restate(self, ts: int) -> None:
        """Says again everything that is true as of `ts`: what said so is gone."""
        if self._paused:
            return
        self._held = None
        self._not_before = ts
        for kind in sorted(self._pauses):
            self._write(_presence_event(kind, ts))
        self._refocus(ts)

    def _configure(self, config: ConfigControl) -> None:
        before, self._rules = self._rules, RecordingRules(config)
        if not self._rules.pause_on_lock and "session_lock" in self._pauses:
            # Nobody is there to end a lock we no longer follow.
            self._handle_unfollowed_lock(config.ts)
        foreground = w.GetForegroundWindow()
        info = resolve_window(foreground) if foreground else None
        # Nothing sent yet: the pump's first focus event is on its way.
        if info is None or self._last_hwnd is None:
            return
        if before.is_private(info.app) != self._rules.is_private(info.app):
            self._refocus(config.ts)
        else:
            self._show_page(foreground, info)

    def _handle_unfollowed_lock(self, ts: int) -> None:
        self._pauses.discard("session_lock")
        if not self._paused:
            self._write(_presence_event("session_unlock", ts))

    def _refocus(self, ts: int) -> None:
        """Says which window is in front, as of `ts`."""
        foreground = w.GetForegroundWindow()
        if foreground and not self._paused:
            self._send_focus(foreground, ts)

    def _handle_due_title(self, due: DueTitle) -> None:
        if self._paused or self._held is not None or due.hwnd != w.GetForegroundWindow():
            return  # switched away meanwhile; the focus event already covered it
        info = resolve_window(due.hwnd)
        if info is None:
            return
        if (info.pid, info.exe_path) != self._last_identity:
            self._send_focus(due.hwnd, due.ts, info)
            return
        if self._titles.accept(info.title):
            self._show_page(due.hwnd, info)
            if self._rules.is_private(info.app):
                return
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
        if self._paused or self._pauses or not self._rules.may_read(info.app, info.title):
            self._scheduler.pause(now_ms())
        else:
            self._scheduler.show(Page(hwnd=hwnd, pid=info.pid, title=info.title), now_ms())

    def _read_due_page(self, now: int) -> None:
        due = self._scheduler.take_due(now)
        if due is None or w.GetForegroundWindow() != due.page.hwnd:
            return
        self._reader.submit(due, ts=now)

    def _handle_text(self, read: TextRead) -> None:
        page = read.page
        # While paused or with reading off, the scheduler has no page.
        if not read.text or page != self._scheduler.page:
            return
        if w.GetForegroundWindow() != page.hwnd:
            return
        # The title as it is now, not the settled one: if they differ, the window
        # is already showing something else and the text may be that.
        info = resolve_window(page.hwnd)
        if (
            info is None
            or info.title != page.title
            or not self._rules.may_read(info.app, info.title)
        ):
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
        held = self._held
        if held is None or now < held.next_check_at:
            return
        if now >= held.give_up_at or w.GetForegroundWindow() != held.hwnd:
            self._release_held()
            return
        info = resolve_window(held.hwnd)
        if info is not None and not _is_bare_frame(info):
            self._send_focus(held.hwnd, held.ts, info)
        else:
            held.next_check_at = now + _FRAME_RECHECK_MS

    def _release_held(self) -> None:
        """Writes a held focus whose app never turned up, without its title."""
        held, self._held = self._held, None
        if held is not None:
            self._write_focus(held.ts, held.frame, title="")

    def _send_focus(self, hwnd: int, ts: int, info: WindowInfo | None = None) -> None:
        resolved = info if info is not None else resolve_window(hwnd)
        if resolved is None:
            log.debug("window vanished before it could be resolved")
            return
        self._last_hwnd = hwnd
        self._last_identity = (resolved.pid, resolved.exe_path)
        self._titles.focus(hwnd, resolved.title)
        if _is_bare_frame(resolved):
            now = now_ms()
            self._scheduler.pause(now)
            self._held = _HeldFocus(
                hwnd=hwnd,
                ts=ts,
                frame=resolved,
                give_up_at=now + _FRAME_RECHECK_FOR_MS,
                next_check_at=now + _FRAME_RECHECK_MS,
            )
            return
        self._held = None
        self._show_page(hwnd, resolved)
        self._write_focus(ts, resolved, resolved.title)

    def _write_focus(self, ts: int, info: WindowInfo, title: str) -> None:
        private = self._rules.is_private(info.app)
        self._write(
            CaptureEvent(
                FocusEvent(
                    v=1,
                    type="focus",
                    ts=ts,
                    # A process id says which app it is, as long as it runs.
                    pid=None if private else info.pid,
                    app=None if private else info.app,
                    exe_path=None if private else info.exe_path,
                    title=None if private else title,
                    excluded=private,
                )
            )
        )

    def _write(self, event: CaptureEvent) -> None:
        event.root.ts = max(event.root.ts, self._not_before)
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
