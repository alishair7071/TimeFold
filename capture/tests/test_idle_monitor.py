"""Idle time across the 32-bit tick counter's wraparound (every ~49.7 days)."""

from timefold_capture.idle_monitor import ticks_between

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
