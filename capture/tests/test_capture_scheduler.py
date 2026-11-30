"""The text capture rule, driven by a fake clock. Every time is in milliseconds."""

from itertools import pairwise

from timefold_capture.capture_scheduler import CaptureScheduler, Page, Prime, Read

A = Page(hwnd=1, pid=10, title="A")
B = Page(hwnd=2, pid=20, title="B")


class Run:
    """Advances the clock in 100 ms steps and notes every read and prime."""

    def __init__(self) -> None:
        self.scheduler = CaptureScheduler()
        self.now = 0
        self.reads: list[tuple[int, Page]] = []
        self.primes: list[tuple[int, Page]] = []

    def show(self, page: Page) -> None:
        self.scheduler.show(page, self.now)

    def wait(self, ms: int) -> None:
        end = self.now + ms
        while self.now < end:
            self.now += 100
            match self.scheduler.take_due(self.now):
                case Read(page=page):
                    self.reads.append((self.now, page))
                case Prime(page=page):
                    self.primes.append((self.now, page))

    def times(self, page: Page) -> list[int]:
        return [at for at, read in self.reads if read == page]


def test_a_visit_of_1_9_s_reads_nothing() -> None:
    run = Run()
    run.show(A)
    run.wait(1_900)
    run.show(B)
    run.wait(1_000)
    assert run.reads == []


def test_a_visit_of_4_s_reads_nothing() -> None:
    run = Run()
    run.show(A)
    run.wait(4_000)
    run.show(B)
    run.wait(4_000)
    assert run.reads == []


def test_a_visit_of_6_s_reads_once_after_priming() -> None:
    run = Run()
    run.show(A)
    run.wait(6_000)
    run.show(B)
    run.wait(1_000)
    assert run.reads == [(5_000, A)]
    assert run.primes == [(2_000, A), (4_000, A)]


def test_a_stay_of_100_s_reads_at_5_45_and_85() -> None:
    run = Run()
    run.show(A)
    run.wait(100_000)
    assert run.times(A) == [5_000, 45_000, 85_000]


def test_rapid_switching_reads_each_window_at_most_twice_in_a_minute() -> None:
    for stay in (500, 2_500, 5_100, 6_000, 7_500, 10_000):
        run = Run()
        while run.now < 60_000:
            run.show(A if (run.now // stay) % 2 == 0 else B)
            run.wait(stay)
        for page in (A, B):
            times = run.times(page)
            assert len(times) <= 2, f"stay {stay}: {times}"
            assert all(b - a >= 40_000 for a, b in pairwise(times))
        assert bool(run.reads) == (stay >= 5_000)


def test_coming_back_waits_out_the_40_s_and_then_reads() -> None:
    run = Run()
    run.show(A)
    run.wait(6_000)
    run.show(B)
    run.wait(6_000)
    run.show(A)  # at 12 s; A was read at 5 s
    run.wait(60_000)
    assert run.times(A) == [5_000, 45_000]


def test_coming_back_after_40_s_still_takes_5_s() -> None:
    run = Run()
    run.show(A)
    run.wait(6_000)
    run.show(B)
    run.wait(54_000)
    run.show(A)  # at 60 s
    run.wait(10_000)
    assert run.times(A) == [5_000, 65_000]


def test_another_tab_in_the_same_window_is_a_fresh_page() -> None:
    run = Run()
    tab = Page(hwnd=A.hwnd, pid=A.pid, title="another tab")
    run.show(A)
    run.wait(6_000)
    run.show(tab)
    run.wait(6_000)
    assert run.reads == [(5_000, A), (11_000, tab)]


def test_showing_the_same_page_again_does_not_restart_it() -> None:
    run = Run()
    run.show(A)
    run.wait(4_000)
    run.show(A)
    run.wait(1_000)
    assert run.times(A) == [5_000]


def test_a_pause_cancels_what_is_pending_and_starts_over_afterwards() -> None:
    run = Run()
    run.show(A)
    run.wait(4_900)
    run.scheduler.pause(run.now)
    assert run.scheduler.page is None
    assert run.scheduler.deadline() is None
    run.wait(60_000)
    assert run.reads == []
    run.show(A)
    run.wait(5_000)
    assert len(run.reads) == 1


def test_a_stay_of_three_minutes_stores_unchanged_text_once() -> None:
    run = Run()
    run.show(A)
    run.wait(180_000)
    assert len(run.reads) == 5
    stored = [run.scheduler.is_new_text(page, "same") for _, page in run.reads]
    assert stored == [True, False, False, False, False]


def test_identical_text_is_stored_once_per_page_even_if_it_changed_in_between() -> None:
    run = Run()
    run.show(A)
    run.wait(6_000)
    new = run.scheduler.is_new_text
    assert [new(A, "x"), new(A, "y"), new(A, "x")] == [True, True, False]


def test_a_title_that_keeps_changing_does_not_store_the_same_text_again() -> None:
    run = Run()
    stored = []
    for second in range(0, 60, 10):
        page = Page(hwnd=1, pid=10, title=f"Clock {second}")
        run.show(page)
        run.wait(10_000)
        stored.append(run.scheduler.is_new_text(page, "same text"))
    assert stored == [True, False, False, False, False, False]


def test_different_windows_may_store_the_same_text() -> None:
    run = Run()
    run.show(A)
    run.wait(1_000)
    run.show(B)
    assert run.scheduler.is_new_text(A, "x")
    assert run.scheduler.is_new_text(B, "x")


def test_pages_are_forgotten_after_ten_minutes() -> None:
    run = Run()
    run.show(A)
    run.wait(6_000)
    assert run.scheduler.is_new_text(A, "x")
    run.show(B)
    run.wait(599_000)
    run.show(A)  # still remembered
    assert not run.scheduler.is_new_text(A, "x")
    run.show(B)
    run.wait(601_000)
    run.show(A)
    assert run.scheduler.is_new_text(A, "x")
    for i in range(1_000):
        run.show(Page(hwnd=i, pid=1, title="t"))
        run.now += 10_000
    assert len(run.scheduler._memory) < 70
    assert len(run.scheduler._latest) < 70


def test_the_deadline_is_the_next_thing_due() -> None:
    scheduler = CaptureScheduler()
    assert scheduler.deadline() is None
    scheduler.show(A, 0)
    assert scheduler.deadline() == 2_000
    scheduler.take_due(2_000)
    assert scheduler.deadline() == 4_000
    scheduler.take_due(4_000)
    assert scheduler.deadline() == 5_000
    scheduler.take_due(5_000)
    assert scheduler.deadline() == 45_000
