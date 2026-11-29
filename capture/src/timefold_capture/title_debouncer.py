"""Decides when a stream of title changes becomes a title_change event.

Browsers, terminals and IDEs rewrite their titles constantly: a loading tab,
a spinner, a download percentage, a clock. Recording each rewrite would flood
the database, so:

- Trailing debounce (750 ms): a change is emitted once the title has been quiet
  for 750 ms, so a burst of rewrites becomes one event with the final title.
- Max wait (10 s): a title that never goes quiet (build progress, a clock) is
  still emitted at least every 10 s. A trailing debounce alone would hold it
  back forever.
- Only the current foreground window is tracked. A focus change resets
  everything.
- A title equal to the last one emitted for this window is dropped.

Pure logic with no clock of its own: every method takes the current time, so
tests drive it with a fake clock.
"""

from dataclasses import dataclass

QUIET_MS = 750
MAX_WAIT_MS = 10_000


@dataclass(frozen=True, slots=True)
class DueTitle:
    hwnd: int
    ts: int  # when the latest change in the burst happened


class TitleDebouncer:
    def __init__(self, quiet_ms: int = QUIET_MS, max_wait_ms: int = MAX_WAIT_MS) -> None:
        self._quiet_ms = quiet_ms
        self._max_wait_ms = max_wait_ms
        self._hwnd: int | None = None
        self._last_title: str | None = None
        self._first_change: int | None = None  # start of the pending burst
        self._last_change: int | None = None  # latest change in the pending burst

    def focus(self, hwnd: int, title: str) -> None:
        """A new foreground window. Its title just went out in the focus event."""
        self._hwnd = hwnd
        self._last_title = title
        self._first_change = None
        self._last_change = None

    def changed(self, hwnd: int, ts: int) -> None:
        """The window's title changed at `ts`. Ignored unless it's the tracked window."""
        if hwnd != self._hwnd:
            return
        if self._first_change is None:
            self._first_change = ts
        self._last_change = ts

    def deadline(self) -> int | None:
        """When the pending burst becomes due, or None if nothing is pending."""
        if self._first_change is None or self._last_change is None:
            return None
        return min(self._last_change + self._quiet_ms, self._first_change + self._max_wait_ms)

    def take_due(self, now: int) -> DueTitle | None:
        """Returns the window whose title should be read now, and clears the burst."""
        deadline = self.deadline()
        if deadline is None or now < deadline or self._hwnd is None or self._last_change is None:
            return None
        due = DueTitle(hwnd=self._hwnd, ts=self._last_change)
        self._first_change = None
        self._last_change = None
        return due

    def accept(self, title: str) -> bool:
        """True if `title` differs from the last one emitted (and records it)."""
        if title == self._last_title:
            return False
        self._last_title = title
        return True
