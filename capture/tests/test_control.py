"""Core's control messages: config, pause, resume and refocus, applied live.

The worker is driven directly, with Windows replaced by one fake window.
"""

import io
import json
import os
import threading
from typing import Any

import pytest
from timefold_contracts import CaptureControl

from timefold_capture import event_worker as ew
from timefold_capture import win32_api
from timefold_capture.control_reader import ControlReader
from timefold_capture.event_worker import EventWorker
from timefold_capture.event_writer import EventWriter
from timefold_capture.raw_signals import (
    ControlReceived,
    ForegroundChanged,
    PresenceChanged,
    PresenceKind,
    TextRead,
    TitleChanged,
    signals,
)
from timefold_capture.title_debouncer import DueTitle
from timefold_capture.window_resolver import WindowInfo

T = 1_000_000


class FakeReader:
    def submit(self, due: object, ts: int) -> None:
        pass


class Desk:
    """One worker, the window in front of it, and what it wrote."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.hwnd = 1
        self.windows: dict[int, WindowInfo] = {1: window("Code.exe", "main.ts")}
        self.now = T
        self._out = io.BytesIO()
        monkeypatch.setattr(win32_api, "GetForegroundWindow", lambda: self.hwnd)
        monkeypatch.setattr(ew, "resolve_window", self.windows.get)
        monkeypatch.setattr(ew, "now_ms", lambda: self.now)
        self.worker = EventWorker(
            signals(),
            EventWriter(self._out),
            threading.Event(),
            lambda: None,
            FakeReader(),  # type: ignore[arg-type]
        )

    def control(self, **fields: object) -> None:
        message = CaptureControl.model_validate({"v": 1, "ts": T, **fields})
        self.worker._handle(ControlReceived(message.root))

    def config(self, *excluded: str, text: bool = True, lock: bool = True, ts: int = T) -> None:
        self.control(
            type="config",
            ts=ts,
            excluded_apps=list(excluded),
            text_reading=text,
            pause_on_lock=lock,
        )

    def focus(self, hwnd: int, ts: int) -> None:
        self.hwnd = hwnd
        self.now = ts
        self.worker._handle(ForegroundChanged(hwnd=hwnd, ts=ts))

    def presence(self, kind: PresenceKind, ts: int) -> None:
        self.worker._handle(PresenceChanged(kind=kind, ts=ts))

    def written(self) -> list[dict[str, Any]]:
        lines = self._out.getvalue().decode().splitlines()
        self._out.seek(0)
        self._out.truncate()
        return [json.loads(line) for line in lines]


def window(app: str, title: str, pid: int = 10) -> WindowInfo:
    return WindowInfo(pid=pid, app=app, exe_path=f"C:\\{app}", title=title)


@pytest.fixture
def desk(monkeypatch: pytest.MonkeyPatch) -> Desk:
    return Desk(monkeypatch)


PRIVATE = {"pid": None, "app": None, "exe_path": None, "title": None, "excluded": True}


def test_an_excluded_app_is_private_and_nothing_names_it(desk: Desk) -> None:
    desk.config("slack.exe")
    desk.windows[2] = window("Slack.exe", "#secret", pid=77)
    desk.focus(2, T + 1)
    desk.worker._handle_due_title(DueTitle(hwnd=2, ts=T + 2))
    desk.windows[2] = window("Slack.exe", "#other secret", pid=77)
    desk.worker._handle(TitleChanged(hwnd=2, ts=T + 3))
    desk.worker._handle_due_title(DueTitle(hwnd=2, ts=T + 3))
    assert desk.written() == [{"v": 1, "type": "focus", "ts": T + 1, **PRIVATE}]
    assert desk.worker._scheduler.page is None, "its text must never be read"


def test_a_config_change_applies_at_once_without_a_restart(desk: Desk) -> None:
    desk.windows[2] = window("Slack.exe", "#general")
    desk.config()
    desk.focus(2, T + 1)
    assert desk.written()[0]["app"] == "Slack.exe"

    desk.config("slack.exe", ts=T + 50)
    assert desk.written() == [{"v": 1, "type": "focus", "ts": T + 50, **PRIVATE}]

    desk.config(ts=T + 90)
    again = desk.written()
    assert [(e["app"], e["ts"]) for e in again] == [("Slack.exe", T + 90)]
    # A change that doesn't concern this app says nothing.
    desk.config("other.exe", ts=T + 99)
    assert desk.written() == []


def test_turning_text_reading_off_stops_reading_at_once(desk: Desk) -> None:
    desk.config()
    desk.focus(1, T)
    page = desk.worker._scheduler.page
    assert page is not None
    desk.config(text=False)
    assert desk.worker._scheduler.page is None
    desk.written()
    # A text that was being read at that moment is dropped.
    desk.worker._handle(TextRead(page=page, ts=T, text="words", truncated=False))
    assert desk.written() == []
    desk.config(text=True)
    assert desk.worker._scheduler.page == page


def test_nothing_is_written_during_a_pause(desk: Desk) -> None:
    desk.config()
    desk.focus(1, T)
    desk.written()
    desk.control(type="pause", ts=T + 10)
    desk.windows[2] = window("chrome.exe", "Inbox")
    desk.focus(2, T + 20)
    desk.presence("idle_start", T + 30)
    desk.presence("idle_end", T + 40)
    desk.worker._handle_due_title(DueTitle(hwnd=2, ts=T + 50))
    desk.config("x.exe", ts=T + 60)
    desk.control(type="refocus", ts=T + 70)
    assert desk.written() == []
    assert desk.worker._scheduler.page is None

    desk.now = T + 90  # Python's clock may be behind core's
    desk.control(type="resume", ts=T + 100)
    assert [(e["type"], e["app"], e["ts"]) for e in desk.written()] == [
        ("focus", "chrome.exe", T + 100)
    ]


def test_pauses_that_still_apply_are_said_again_at_the_resume(desk: Desk) -> None:
    desk.config()
    desk.presence("session_lock", T + 1)
    desk.written()
    desk.control(type="pause", ts=T + 10)
    desk.presence("idle_start", T + 20)
    desk.control(type="resume", ts=T + 100)
    assert [(e["type"], e["ts"]) for e in desk.written()] == [
        ("idle_start", T + 100),
        ("session_lock", T + 100),
        ("focus", T + 100),
    ]


def test_nothing_after_a_resume_is_dated_before_it(desk: Desk) -> None:
    desk.config()
    desk.focus(1, T)
    desk.control(type="pause", ts=T + 10)
    desk.control(type="resume", ts=T + 100_000)
    desk.written()
    # Idle is dated at the last input, which was during the pause.
    desk.presence("idle_start", T + 50_000)
    assert desk.written()[0]["ts"] == T + 100_000


def test_refocus_says_which_window_is_in_front(desk: Desk) -> None:
    desk.config()
    desk.focus(1, T)
    desk.written()
    desk.control(type="refocus", ts=T + 500)
    assert [(e["app"], e["ts"]) for e in desk.written()] == [("Code.exe", T + 500)]
    # Everything was deleted, also what said that you are away.
    desk.presence("idle_start", T + 600)
    desk.written()
    desk.control(type="refocus", ts=T + 700)
    assert [(e["type"], e["ts"]) for e in desk.written()] == [
        ("idle_start", T + 700),
        ("focus", T + 700),
    ]


def test_without_pause_on_lock_the_lock_is_not_recorded(desk: Desk) -> None:
    desk.config(lock=False)
    desk.presence("session_lock", T + 1)
    desk.presence("session_unlock", T + 2)
    assert desk.written() == []
    # Switched off while locked: the lock already recorded has to end.
    desk.config(lock=True)
    desk.presence("session_lock", T + 3)
    desk.config(lock=False, ts=T + 4)
    assert [e["type"] for e in desk.written()] == ["session_lock", "session_unlock"]


FRAME = window("ApplicationFrameHost.exe", "Calculator", pid=5)


def test_an_excluded_store_app_never_shows_its_name(desk: Desk) -> None:
    desk.config("calculatorapp.exe")
    desk.windows[3] = FRAME
    desk.focus(3, T + 10)
    assert desk.written() == [], "the frame's title would already say it"
    desk.worker._recheck_frame(T + 300)
    assert desk.written() == []
    desk.windows[3] = window("CalculatorApp.exe", "Calculator")
    desk.worker._recheck_frame(T + 600)
    assert desk.written() == [{"v": 1, "type": "focus", "ts": T + 10, **PRIVATE}]


def test_a_store_app_keeps_the_time_it_came_to_the_front(desk: Desk) -> None:
    desk.config()
    desk.windows[3] = FRAME
    desk.focus(3, T + 10)
    desk.windows[3] = window("CalculatorApp.exe", "Calculator")
    desk.worker._recheck_frame(T + 600)
    assert [(e["app"], e["ts"]) for e in desk.written()] == [("CalculatorApp.exe", T + 10)]


@pytest.mark.parametrize("ending", ["another window", "a pause", "too long"])
def test_a_store_app_never_identified_goes_out_without_its_title(desk: Desk, ending: str) -> None:
    desk.config("calculatorapp.exe")
    desk.windows[3] = FRAME
    desk.focus(3, T + 10)
    if ending == "another window":
        desk.focus(1, T + 100)
    elif ending == "a pause":
        desk.control(type="pause", ts=T + 100)
    else:
        desk.worker._recheck_frame(T + 10_000)
    first = desk.written()[0]
    assert (first["app"], first["title"], first["ts"]) == ("ApplicationFrameHost.exe", "", T + 10)


def test_reader_passes_messages_on_in_order_and_reports_the_end() -> None:
    read_fd, write_fd = os.pipe()
    gone = threading.Event()
    reader = ControlReader(read_fd, gone.set)
    reader.start()
    queue = signals()
    config = {
        **{"v": 1, "type": "config", "ts": 1, "excluded_apps": ["é.exe"]},
        **{"text_reading": True, "pause_on_lock": True},
    }
    raw = b'{"v":1,"type":"pause","ts":1}\n' + json.dumps(config).encode() + b"\n"
    os.write(write_fd, b"not json\n" + raw[:10])
    assert not reader.configured.is_set()
    os.write(write_fd, raw[10:])
    assert reader.configured.wait(5)
    received = [queue.get(timeout=5), queue.get(timeout=5)]
    assert [s.control.type for s in received if isinstance(s, ControlReceived)] == [
        "pause",
        "config",
    ]
    assert not gone.is_set()
    os.close(write_fd)
    assert gone.wait(5)
    reader.join(5)
    os.close(read_fd)


def test_reader_never_waits_for_a_config_from_a_parent_that_is_gone() -> None:
    read_fd, write_fd = os.pipe()
    os.close(write_fd)
    gone = threading.Event()
    reader = ControlReader(read_fd, gone.set)
    reader.start()
    assert reader.configured.wait(5)
    assert gone.is_set()
    os.close(read_fd)
