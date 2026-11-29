"""Title debouncing, driven by a fake clock: every time below is a plain integer."""

from timefold_capture.title_debouncer import MAX_WAIT_MS, QUIET_MS, DueTitle, TitleDebouncer

WINDOW = 0x1234
OTHER = 0x5678


def _debouncer() -> TitleDebouncer:
    debouncer = TitleDebouncer()
    debouncer.focus(WINDOW, "first title")
    return debouncer


def test_a_burst_becomes_one_event_after_it_goes_quiet() -> None:
    debouncer = _debouncer()
    for ts in (0, 100, 200):
        debouncer.changed(WINDOW, ts)

    assert debouncer.take_due(200 + QUIET_MS - 1) is None
    assert debouncer.take_due(200 + QUIET_MS) == DueTitle(hwnd=WINDOW, ts=200)
    assert debouncer.take_due(10_000) is None, "a due burst is taken only once"


def test_a_title_that_never_stops_changing_is_emitted_every_10_s() -> None:
    debouncer = _debouncer()
    emitted: list[int] = []

    # A clock in the title bar: it changes every 100 ms for 25 s, never quiet.
    for now in range(0, 25_001, 100):
        debouncer.changed(WINDOW, now)
        due = debouncer.take_due(now)
        if due is not None:
            emitted.append(now)

    # The first burst started at 0 and is forced out at 10 000. The next starts
    # with the change at 10 100 and is forced out 10 s later.
    assert emitted == [MAX_WAIT_MS, 100 + 2 * MAX_WAIT_MS]


def test_deadline_is_the_earlier_of_quiet_and_max_wait() -> None:
    debouncer = _debouncer()
    assert debouncer.deadline() is None
    debouncer.changed(WINDOW, 0)
    assert debouncer.deadline() == QUIET_MS
    debouncer.changed(WINDOW, 9_900)
    assert debouncer.deadline() == MAX_WAIT_MS


def test_changes_to_other_windows_are_ignored() -> None:
    debouncer = _debouncer()
    debouncer.changed(OTHER, 0)
    assert debouncer.deadline() is None


def test_a_focus_change_drops_the_pending_burst() -> None:
    debouncer = _debouncer()
    debouncer.changed(WINDOW, 0)
    debouncer.focus(OTHER, "other")
    assert debouncer.take_due(5_000) is None


def test_an_unchanged_title_is_not_emitted() -> None:
    debouncer = _debouncer()
    assert not debouncer.accept("first title"), "same as the focus event's title"
    assert debouncer.accept("second title")
    assert not debouncer.accept("second title")
    assert debouncer.accept("first title"), "changing back is a real change"
