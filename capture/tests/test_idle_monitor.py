"""Idle time across the 32-bit tick counter's wraparound (every ~49.7 days)."""

from timefold_capture.idle_monitor import IdleTracker, ticks_between
from timefold_capture.raw_signals import PresenceChanged

WRAP = 2**32


def test_plain_difference() -> None:
    assert ticks_between(1_000, 61_000) == 60_000


def test_across_the_wrap() -> None:
    # Last input 2 s before the counter wrapped, checked 3 s after it.
    last_input = WRAP - 2_000
    now = 3_000
    assert ticks_between(last_input, now) == 5_000


def test_no_time_passed() -> None:
    assert ticks_between(WRAP - 1, WRAP - 1) == 0


def _walk(tracker: IdleTracker, last_input: int, until: int) -> list[PresenceChanged]:
    """Checks every 5 s, as the monitor does, with no input after `last_input`."""
    found = (tracker.check(now, now - last_input) for now in range(last_input, until + 1, 5_000))
    return [signal for signal in found if signal is not None]


def test_reading_for_150_s_without_input_is_not_idle() -> None:
    assert _walk(IdleTracker(started_at=0), last_input=1_000, until=151_000) == []


def test_walking_away_for_5_minutes_is_idle_from_the_last_input() -> None:
    tracker = IdleTracker(started_at=0)
    left_at = 10_000
    assert _walk(tracker, last_input=left_at, until=left_at + 300_000) == [
        PresenceChanged(kind="idle_start", ts=left_at)
    ]
    back_at = left_at + 302_000
    assert tracker.check(now=back_at + 3_000, idle_ms=3_000) == PresenceChanged(
        kind="idle_end", ts=back_at
    )


def test_idle_is_never_dated_before_capture_started() -> None:
    tracker = IdleTracker(started_at=500_000)
    assert tracker.check(now=500_000, idle_ms=400_000) == PresenceChanged(
        kind="idle_start", ts=500_000
    )
