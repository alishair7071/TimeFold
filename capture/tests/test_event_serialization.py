"""The stdout protocol: what capture writes must be one valid contract line per event."""

import io
import json

import pytest
from pydantic import ValidationError
from timefold_contracts import CaptureEvent, FocusEvent

from timefold_capture.event_writer import EventWriter


def _focus(**overrides: object) -> CaptureEvent:
    fields: dict[str, object] = {
        "v": 1,
        "type": "focus",
        "ts": 1_764_345_600_123,
        "pid": 4120,
        "app": "chrome.exe",
        "title": "TimeFold",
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
        "title": "Café 🦊\nsecond line",
    }


def test_null_app_is_serialized_as_null() -> None:
    stream = io.BytesIO()
    EventWriter(stream).write(_focus(app=None))
    assert json.loads(stream.getvalue())["app"] is None


@pytest.mark.parametrize(
    "overrides",
    [
        {"v": 2},
        {"type": "other"},
        {"ts": -1},
        {"ts": 1.5},
        {"pid": "4120x"},
        {"title": None},
        {"extra": True},
    ],
)
def test_generated_model_rejects_malformed_events(overrides: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        _focus(**overrides)
