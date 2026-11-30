"""Text normalising, exclusions, and the reader's time limit with real processes."""

import sys
import threading
import time

from timefold_capture.capture_scheduler import Page, Prime, Read
from timefold_capture.raw_signals import TextRead, signals
from timefold_capture.text_normaliser import MAX_CHARS, cap, normalise, text_hash
from timefold_capture.text_reader_client import READ_TIMEOUT_S, TextReaderClient
from timefold_capture.unread_apps import is_readable


def test_collapses_whitespace_but_keeps_lines() -> None:
    assert normalise("  a \t b\r\n\r\n  c\N{NO-BREAK SPACE}d  \n") == "a b\nc d"
    assert normalise("Save\nSave\nCancel\nSave") == "Save\nCancel\nSave"


def test_spacing_differences_do_not_change_the_hash() -> None:
    assert text_hash(normalise("a  b\n\nc")) == text_hash(normalise(" a b \r\nc "))


def test_masked_passwords_leave_no_trace_not_even_their_length() -> None:
    bullet, circle = chr(0x2022), chr(0x25CF)
    assert normalise(f"Password {bullet * 6} Log in") == "Password Log in"
    assert normalise(circle * 4) == ""
    assert "*" not in normalise("pin ****")


def test_broken_and_control_characters_become_safe() -> None:
    text = normalise("a\ud800b \x00\x02\x03c \N{OBJECT REPLACEMENT CHARACTER} d 😀")
    text.encode("utf-8")  # must not raise
    assert all(ord(c) >= 32 for c in text)
    assert "\U0001f600" in text


def test_caps_length() -> None:
    assert cap("x" * MAX_CHARS) == ("x" * MAX_CHARS, False)
    assert cap("x" * (MAX_CHARS + 1)) == ("x" * MAX_CHARS, True)


def test_never_reads_password_managers_private_windows_or_timefold() -> None:
    for app in ("1Password.exe", "Bitwarden.exe", "KeePass.exe", "KeePassXC.exe", "TimeFold.exe"):
        assert not is_readable(app, "anything")
    assert not is_readable(None, "a protected process")
    assert not is_readable("msedge.exe", "Bank - [InPrivate] - Microsoft Edge")
    assert is_readable("msedge.exe", "Bank - Microsoft Edge")
    # Someone else's title may say so without being a private window.
    assert is_readable("chrome.exe", "What is [InPrivate]? - Google Chrome")


# A stand-in reader: a real process speaking the real protocol. It answers with
# the window handle, except that handle 666 is a frozen app and 13 a crash.
FAKE_READER = """
import json, sys, time
print(json.dumps({"ready": True}), flush=True)
for line in sys.stdin:
    r = json.loads(line)
    if r["hwnd"] == 666: time.sleep(60)
    if r["hwnd"] == 13: sys.exit(1)
    print(json.dumps({"id": r["id"], "status": "ok",
                      "text": f"{r['op']} {r['hwnd']}", "truncated": False}), flush=True)
"""


def _page(hwnd: int) -> Page:
    return Page(hwnd=hwnd, pid=1, title="t")


def _next_text(timeout: float) -> TextRead:
    result = signals().get(timeout=timeout)
    assert isinstance(result, TextRead)
    return result


def test_a_frozen_app_costs_one_timeout_and_the_reader_recovers() -> None:
    stop = threading.Event()
    client = TextReaderClient(stop, [sys.executable, "-c", FAKE_READER])
    client.start()
    try:
        client.submit(Read(_page(1)), ts=1)
        assert _next_text(10).text == "read 1"

        started = time.monotonic()
        client.submit(Read(_page(666)), ts=2)
        assert time.monotonic() - started < 0.2, "submitting must never block"
        assert _next_text(10).text is None
        assert time.monotonic() - started < READ_TIMEOUT_S + 1

        client.submit(Read(_page(2)), ts=3)
        assert _next_text(10).text == "read 2"
    finally:
        stop.set()
        client.join(5)


def test_a_crashed_reader_is_replaced() -> None:
    stop = threading.Event()
    client = TextReaderClient(stop, [sys.executable, "-c", FAKE_READER])
    client.start()
    try:
        client.submit(Read(_page(13)), ts=1)
        assert _next_text(10).text is None
        client.submit(Read(_page(7)), ts=2)
        assert _next_text(10) == TextRead(page=_page(7), ts=2, text="read 7", truncated=False)
    finally:
        stop.set()
        client.join(5)


def test_a_newer_request_replaces_one_that_is_still_waiting() -> None:
    stop = threading.Event()
    client = TextReaderClient(stop, [sys.executable, "-c", FAKE_READER])
    # Not started yet, so both are still waiting.
    client.submit(Prime(_page(1)), ts=1)
    client.submit(Read(_page(2)), ts=2)
    client.start()
    try:
        assert _next_text(10).text == "read 2"
    finally:
        stop.set()
        client.join(5)
