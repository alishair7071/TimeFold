"""Decides when the text of a page is read. The whole rule, and nothing else.

A PAGE is (window handle, process id, settled window title). "Settled" is what
the title debouncer emits: a tab that is still loading is not a new page yet.

THE RULE
1. Two seconds on a page make a session. (Decided by storage, not here.)
2. Five seconds on a page: read its text.
3. Still on the same page: read again every 40 seconds.
4. A page is never read twice within 40 seconds, however often you come back.
   Remembered per page for 10 minutes after it was last seen.
5. Another app, or another settled title in the same app, is a fresh page.
6. Identical text is never stored twice for the same page. Nothing is read while
   idle, locked or asleep.

One addition to rule 6: text identical to the window's latest stored text isn't
stored again either, even under a new title. A title with a clock or a counter
in it makes a "fresh page" every few seconds, all showing the same text.

PRIMING: Chromium-based apps build the tree that text is read from only once
someone asks, and the first question finds an almost empty one. So a page is
"primed" (asked, answer ignored) before its first read. Twice: the first wakes the
tree, the second makes it lay out its lines, without which the first real read
would come out slightly different from the next and be stored as new text.

Pure logic with no clock of its own: every method takes the current time, so
tests drive it with a fake clock.
"""

from dataclasses import dataclass, field

READ_AFTER_MS = 5_000
READ_EVERY_MS = 40_000
PRIME_AFTER_MS = (2_000, 4_000)
FORGET_AFTER_MS = 600_000


@dataclass(frozen=True, slots=True)
class Page:
    hwnd: int
    pid: int
    title: str


@dataclass(frozen=True, slots=True)
class Prime:
    page: Page


@dataclass(frozen=True, slots=True)
class Read:
    page: Page


@dataclass(slots=True)
class _Memory:
    last_seen: int
    last_read: int | None = None
    hashes: set[str] = field(default_factory=set)


class CaptureScheduler:
    def __init__(self) -> None:
        self._page: Page | None = None
        self._prime_at: list[int] = []
        self._read_at: int | None = None
        self._memory: dict[Page, _Memory] = {}
        # The latest stored text's hash per (window, process). See the addition
        # to rule 6. Cleared together with the window's last page.
        self._latest: dict[tuple[int, int], str] = {}

    @property
    def page(self) -> Page | None:
        """The page being watched, or None while there is none or it is paused."""
        return self._page

    def show(self, page: Page, now: int) -> None:
        """This page is in front now. Saying so again changes nothing."""
        if page == self._page:
            return
        self._forget(now)
        self._leave(now)
        memory = self._memory.setdefault(page, _Memory(last_seen=now))
        memory.last_seen = now
        self._page = page
        self._prime_at = [now + after for after in PRIME_AFTER_MS]
        self._read_at = now + READ_AFTER_MS
        if memory.last_read is not None:
            self._read_at = max(self._read_at, memory.last_read + READ_EVERY_MS)

    def pause(self, now: int) -> None:
        """Idle, locked or asleep, or no readable page: cancel everything pending."""
        self._leave(now)

    def deadline(self) -> int | None:
        """When take_due() will next have something, or None."""
        pending = self._prime_at if self._read_at is None else [*self._prime_at, self._read_at]
        return min(pending, default=None)

    def take_due(self, now: int) -> Prime | Read | None:
        page = self._page
        if page is None:
            return None
        if self._read_at is not None and now >= self._read_at:
            self._prime_at = []
            self._read_at = now + READ_EVERY_MS
            # The attempt counts, not its success: an app that can't be read is
            # asked again in 40 seconds, not at once.
            self._memory[page].last_read = now
            return Read(page)
        if self._prime_at and now >= self._prime_at[0]:
            self._prime_at = self._prime_at[1:]
            return Prime(page)
        return None

    def is_new_text(self, page: Page, text_hash: str) -> bool:
        """Whether this text should be stored, and remembers that it was."""
        window = (page.hwnd, page.pid)
        memory = self._memory.get(page)
        if memory is None or text_hash in memory.hashes or self._latest.get(window) == text_hash:
            return False
        memory.hashes.add(text_hash)
        self._latest[window] = text_hash
        return True

    def _leave(self, now: int) -> None:
        if self._page is not None:
            self._memory[self._page].last_seen = now
        self._page = None
        self._prime_at = []
        self._read_at = None

    def _forget(self, now: int) -> None:
        """Drop pages not seen for 10 minutes, so memory can't grow without bound."""
        for page, memory in list(self._memory.items()):
            if page != self._page and now - memory.last_seen >= FORGET_AFTER_MS:
                del self._memory[page]
        alive = {(page.hwnd, page.pid) for page in self._memory}
        for window in list(self._latest):
            if window not in alive:
                del self._latest[window]
