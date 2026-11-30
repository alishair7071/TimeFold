"""What the Win32 callbacks and the other threads hand to the event worker.

Every source (two WinEvent hooks, the hidden window's WndProc, the idle monitor,
the text reader, core's control messages) puts a small raw signal on ONE queue,
and one thread, the event worker, turns them into contract events. One consumer
means stdout order is exactly the order things happened, with no locking between
producers.

Raw signals carry only what is cheap to read at the moment: a window handle,
a kind, a timestamp. Titles and process paths are looked up later, on the
worker thread, because those calls cross into other processes and can be slow.
"""

import queue
import time
from dataclasses import dataclass
from typing import Literal

from timefold_contracts import ConfigControl, PauseControl, RefocusControl, ResumeControl

from timefold_capture.capture_scheduler import Page


@dataclass(frozen=True, slots=True)
class ForegroundChanged:
    hwnd: int
    ts: int  # epoch milliseconds, UTC


@dataclass(frozen=True, slots=True)
class TitleChanged:
    hwnd: int
    ts: int


PresenceKind = Literal[
    "idle_start",
    "idle_end",
    "session_lock",
    "session_unlock",
    "system_suspend",
    "system_resume",
]


@dataclass(frozen=True, slots=True)
class PresenceChanged:
    kind: PresenceKind
    ts: int


@dataclass(frozen=True, slots=True)
class TextRead:
    """The text reader's answer. `text` is None if the page was unreadable this time."""

    page: Page
    ts: int  # when it was asked for
    text: str | None
    truncated: bool


@dataclass(frozen=True, slots=True)
class ControlReceived:
    """Core said something on stdin."""

    control: ConfigControl | PauseControl | ResumeControl | RefocusControl


RawSignal = ForegroundChanged | TitleChanged | PresenceChanged | TextRead | ControlReceived

# SimpleQueue.put never blocks and never raises, which is exactly what a
# callback running inside Win32 needs.
_signals: queue.SimpleQueue[RawSignal] = queue.SimpleQueue()

# Callbacks can't log (logging can raise, see event_pump.py), so they count
# their failures here and the worker reports them.
_callback_failures = [0]


def signals() -> queue.SimpleQueue[RawSignal]:
    return _signals


def now_ms() -> int:
    """Wall-clock time as epoch milliseconds, UTC."""
    return time.time_ns() // 1_000_000


def record_callback_failure() -> None:
    _callback_failures[0] += 1


def callback_failure_count() -> int:
    return _callback_failures[0]
