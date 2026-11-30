"""The text reader process: reads what is visible in a window, through UI Automation.

`timefold_capture --read-text` runs this, as a child of capture. A separate
process because a UI Automation call into a frozen app can block for a long time
and nothing can interrupt it from inside. Capture kills this process and starts
another (text_reader_client.py); focus and title capture never notice.

PROTOCOL: one JSON object per line. Requests on stdin:
  {"id": 1, "op": "prime" | "read", "hwnd": 123}
Answers on stdout, after one {"ready": true} once COM is up:
  {"id": 1, "status": "ok", "text": "...", "truncated": false}
  {"id": 1, "status": "unreadable"}
Nothing else is ever written to stdout, and no text is ever logged.
"""

import ctypes
import json
import os
import queue
import sys
import threading
import time
from ctypes import wintypes
from typing import Any

from timefold_capture import win32_api as w
from timefold_capture.text_normaliser import MAX_CHARS, cap, normalise

MAX_ELEMENTS = 3_000
MAX_WALK_SECONDS = 1.0

# UI Automation ids, from UIAutomationClient.h.
_NAME = 30005
_CONTROL_TYPE = 30003
_IS_PASSWORD = 30019
_IS_OFFSCREEN = 30022
_TEXT_PATTERN = 10014
_EDIT = 50004
_DOCUMENT = 50030
_DESCENDANTS = 4
_START = 0  # TextPatternRangeEndpoint_Start
_END = 1  # TextPatternRangeEndpoint_End

_LINE = 3  # TextUnit_Line
_CHROMIUM = "Chrome"  # the framework id of everything built on Chromium

# Away from scroll bars and rounded corners.
_INSET_PX = 12
# Looking for a line that is shown, from the top and from the bottom.
_ROW_PX = 24
_MAX_ROWS = 14
_MAX_PROBE_SECONDS = 0.35


class Unreadable(Exception):  # noqa: N818 - a normal outcome, not an error
    """The window is gone, or won't answer."""


class TextReader:
    """Create and use on one thread: COM objects belong to it."""

    def __init__(self) -> None:
        # COM threading model for this thread, read by comtypes as it is first
        # imported. 0 is multi-threaded: UI Automation clients must not be in a
        # single-threaded apartment without pumping messages.
        sys.coinit_flags = 0  # type: ignore[attr-defined]
        from _ctypes import COMError  # noqa: PLC0415

        import comtypes  # noqa: PLC0415 - must come after the line above
        import comtypes.client  # noqa: PLC0415

        try:
            from comtypes.gen import UIAutomationClient  # noqa: PLC0415
        except ImportError:
            # Generated on first use in development; the packaged exe contains
            # it (see timefold-capture.spec).
            comtypes.client.GetModule("UIAutomationCore.dll")
            from comtypes.gen import UIAutomationClient  # noqa: PLC0415

        self._uia: Any = UIAutomationClient
        self._com_error = COMError
        self._automation: Any = comtypes.client.CreateObject(
            self._uia.CUIAutomation8, interface=self._uia.IUIAutomation2
        )
        # Windows' own limits on a provider that doesn't answer. Not enough by
        # themselves, hence the process; but usually they let us fail cleanly.
        self._automation.ConnectionTimeout = 1_000
        self._automation.TransactionTimeout = 1_000

        # THE MAIN PERFORMANCE LEVER. Every property read of an element is a call
        # into the other process and back, around a tenth of a millisecond to
        # several. A cache request fetches these four together with the element
        # itself, so walking an element costs one or two calls instead of six.
        self._cache: Any = self._automation.CreateCacheRequest()
        for prop in (_NAME, _CONTROL_TYPE, _IS_PASSWORD, _IS_OFFSCREEN):
            self._cache.AddProperty(prop)
        # The control view skips layout elements that show nothing.
        self._walker: Any = self._automation.CreateTreeWalker(self._automation.ControlViewCondition)
        self._is_document: Any = self._automation.CreatePropertyCondition(_CONTROL_TYPE, _DOCUMENT)

    def prime(self, hwnd: int) -> None:
        """Makes Chromium-based apps build what is read from. Keeps nothing."""
        try:
            document = self._document(self._window(hwnd))
            if document is not None and not document.CurrentIsPassword:
                self._document_text(document, hwnd)
        except self._com_error as error:
            raise Unreadable from error

    def read(self, hwnd: int) -> tuple[str, bool]:
        """The window's visible text, normalised, and whether a cap was hit."""
        try:
            window = self._window(hwnd)
            document = self._document(window)
            # With a document, only the document: a browser's toolbar holds the
            # titles of all open tabs, which would be in every text it shows.
            if document is not None and not document.CurrentIsPassword:
                raw = self._document_text(document, hwnd)
                if raw is not None and raw.strip():
                    text, cut = cap(normalise(raw))
                    return text, cut or len(raw) >= MAX_CHARS
            return self._walk(document if document is not None else window)
        except self._com_error as error:
            raise Unreadable from error

    def _window(self, hwnd: int) -> Any:
        element = self._automation.ElementFromHandle(hwnd)
        if not element:
            raise Unreadable
        return element

    def _document(self, window: Any) -> Any | None:
        # Null pointers from COM are falsy, not None.
        return window.FindFirst(_DESCENDANTS, self._is_document) or None

    # --- documents ----------------------------------------------------------

    def _document_text(self, document: Any, hwnd: int) -> str | None:
        """Only what is visible: DocumentRange would return the whole page."""
        pattern = document.GetCurrentPattern(_TEXT_PATTERN)
        if not pattern:
            return None
        text: Any = pattern.QueryInterface(self._uia.IUIAutomationTextPattern)
        # Chromium (Chrome, Edge, Electron apps) has no useful answer to "which
        # ranges are visible", and takes up to 22 seconds not to give it on a
        # large page. There, take the text between the corners of what is shown.
        if document.CurrentFrameworkId == _CHROMIUM:
            return self._text_between_corners(text, document, hwnd)
        return self._visible_ranges(text)

    def _visible_ranges(self, text: Any) -> str:
        ranges = text.GetVisibleRanges()
        if not ranges:
            return ""
        parts: list[str] = []
        left = MAX_CHARS
        for i in range(ranges.Length):
            part: str = ranges.GetElement(i).GetText(left) or ""
            parts.append(part)
            left -= len(part)
            if left <= 0:
                break
        return "\n".join(parts)

    def _text_between_corners(self, text: Any, document: Any, hwnd: int) -> str | None:
        area = document.CurrentBoundingRectangle
        frame = wintypes.RECT()
        if not w.GetWindowRect(hwnd, ctypes.byref(frame)):
            return None
        # The document can be far larger than the window that shows part of it.
        left = max(area.left, frame.left) + _INSET_PX
        top = max(area.top, frame.top) + _INSET_PX
        right = min(area.right, frame.right) - 2 * _INSET_PX
        bottom = min(area.bottom, frame.bottom) - _INSET_PX
        if right <= left or bottom <= top:
            return None
        # Row by row inwards, and in each row at both sides and the middle: a margin
        # or an input field at one of them often has no text to offer.
        rows = range(0, min(bottom - top, _MAX_ROWS * _ROW_PX), _ROW_PX)
        middle = (left + right) // 2
        first = self._visible_spot(
            text, [wintypes.POINT(x, top + y) for y in rows for x in (left, middle, right)]
        )
        last = self._visible_spot(
            text, [wintypes.POINT(x, bottom - y) for y in rows for x in (right, middle, left)]
        )
        if first is None or last is None:
            return None
        whole = first.Clone()
        # From the start of its line: the spot itself may be in the middle of one.
        whole.ExpandToEnclosingUnit(_LINE)
        if whole.CompareEndpoints(_START, last, _END) >= 0:
            return None
        whole.MoveEndpointByRange(_END, last, _END)
        return whole.GetText(MAX_CHARS) or ""

    def _visible_spot(self, text: Any, points: list[wintypes.POINT]) -> Any | None:
        """The text position at the first of these points that is really on screen.

        A point on blank space answers with the nearest text, which may be far
        outside the window. Text that isn't shown has no rectangles, but on huge
        pages nothing has, and then the element around it has to say.
        """
        started = time.monotonic()
        for point in points:
            spot = text.RangeFromPoint(point)
            if spot:
                # Only a copy is expanded: building a range up to an expanded one
                # took over a second on a huge page, up to a plain spot nothing.
                line = spot.Clone()
                line.ExpandToEnclosingUnit(_LINE)
                if line.GetBoundingRectangles() or _is_shown(line.GetEnclosingElement()):
                    return spot
            if time.monotonic() - started > _MAX_PROBE_SECONDS:
                break
        return None

    # --- everything else ----------------------------------------------------

    def _walk(self, root: Any) -> tuple[str, bool]:
        """The names of visible elements, depth first, in order, within the caps.

        One element at a time on purpose. Asking for all children at once looks
        cheaper, but is a single call that nothing can stop: for a page with
        24,000 of them it took 45 seconds.
        """
        started = time.monotonic()
        parts: list[str] = []
        chars = 0
        seen = 0
        truncated = False
        stack: list[Any] = [self._walker.GetFirstChildElementBuildCache(root, self._cache)]
        while stack:
            element = stack.pop()
            if not element:
                continue
            seen += 1
            if (
                seen > MAX_ELEMENTS
                or chars >= MAX_CHARS
                or time.monotonic() - started > MAX_WALK_SECONDS
            ):
                truncated = True
                break
            stack.append(self._walker.GetNextSiblingElementBuildCache(element, self._cache))
            # A hidden or password element is skipped with everything inside it.
            if element.CachedIsPassword or element.CachedIsOffscreen:
                continue
            name: str = element.CachedName or ""
            if element.CachedControlType == _EDIT:
                name = f"{name}\n{self._edit_text(element)}"
            if name.strip():
                parts.append(name)
                chars += len(name)
            stack.append(self._walker.GetFirstChildElementBuildCache(element, self._cache))
        text, cut = cap(normalise("\n".join(parts)))
        return text, truncated or cut

    def _edit_text(self, element: Any) -> str:
        pattern = element.GetCurrentPattern(_TEXT_PATTERN)
        if not pattern:
            return ""
        return self._visible_ranges(pattern.QueryInterface(self._uia.IUIAutomationTextPattern))


def _is_shown(element: Any) -> bool:
    return bool(element) and not element.CurrentIsOffscreen


def _read_requests(requests: "queue.SimpleQueue[str]") -> None:
    # On its own thread: while the main thread is stuck inside a frozen app, this
    # one still sees stdin close and ends the process. That is why the reader
    # can't outlive capture. os._exit because a normal exit would wait for the
    # stuck thread.
    for line in sys.stdin:
        requests.put(line)
    os._exit(0)


def _answer(reader: TextReader, request: dict[str, Any]) -> dict[str, Any]:
    try:
        if request["op"] == "prime":
            reader.prime(request["hwnd"])
            return {"id": request["id"], "status": "ok", "text": "", "truncated": False}
        text, truncated = reader.read(request["hwnd"])
    except Unreadable:
        return {"id": request["id"], "status": "unreadable"}
    return {"id": request["id"], "status": "ok", "text": text, "truncated": truncated}


def run_text_reader() -> int:
    requests: queue.SimpleQueue[str] = queue.SimpleQueue()
    reader = TextReader()
    threading.Thread(target=_read_requests, args=(requests,), daemon=True).start()

    def send(message: dict[str, Any]) -> None:
        sys.stdout.buffer.write(json.dumps(message).encode("ascii") + b"\n")
        sys.stdout.buffer.flush()

    send({"ready": True})
    while True:
        send(_answer(reader, json.loads(requests.get())))
