"""The stdout protocol: what capture writes must be one valid contract line per event."""

import io
import json

import pytest
from pydantic import ValidationError
from timefold_contracts import CaptureEvent, FocusEvent, IdleStartEvent

from timefold_capture.event_writer import EventWriter

CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"


def _focus(**overrides: object) -> CaptureEvent:
    fields: dict[str, object] = {
        "v": 1,
        "type": "focus",
        "ts": 1_764_345_600_123,
        "pid": 4120,
        "app": "chrome.exe",
        "exe_path": CHROME_PATH,
        "title": "TimeFold",
        "excluded": False,
    }
    fields.update(overrides)
    return CaptureEvent(FocusEvent.model_validate(fields))


def test_writes_exactly_one_utf8_json_line() -> None:
    stream = io.BytesIO()
    EventWriter(stream).write(_focus(title="Café 🦊\nsecond line"))

    raw = stream.getvalue()
    assert raw.endswith(b"\n")
    assert raw.count(b"\n") == 1, "a newline inside a title must be escaped, not emitted"
    assert json.loads(raw.decode("utf-8")) == {
        "v": 1,
        "type": "focus",
        "ts": 1_764_345_600_123,
        "pid": 4120,
        "app": "chrome.exe",
        "exe_path": CHROME_PATH,
        "title": "Café 🦊\nsecond line",
        "excluded": False,
    }


def test_null_app_is_serialized_as_null() -> None:
    stream = io.BytesIO()
    EventWriter(stream).write(_focus(app=None, exe_path=None))
    line = json.loads(stream.getvalue())
    assert line["app"] is None
    assert line["exe_path"] is None


def test_presence_events_are_a_bare_timestamp() -> None:
    stream = io.BytesIO()
    EventWriter(stream).write(CaptureEvent(IdleStartEvent(v=1, type="idle_start", ts=5)))
    assert json.loads(stream.getvalue()) == {"v": 1, "type": "idle_start", "ts": 5}


@pytest.mark.parametrize(
    "overrides",
    [
        {"v": 2},
        {"type": "other"},
        {"ts": -1},
        {"ts": 1.5},
        {"pid": "4120x"},
        {"title": 42},
        {"exe_path": 42},
        {"extra": True},
    ],
)
def test_generated_model_rejects_malformed_events(overrides: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        _focus(**overrides)
