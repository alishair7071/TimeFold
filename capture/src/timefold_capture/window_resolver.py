"""Turns a window handle into (pid, executable name, title).

Runs on the resolver thread, never in the hook callback: these calls cross into
other processes' state and can take milliseconds.
"""

import ctypes
import logging
import ntpath
from ctypes import wintypes
from dataclasses import dataclass

from timefold_capture import win32_api as w

log = logging.getLogger(__name__)

# QueryFullProcessImageNameW wants a buffer size up front. 32767 is the longest
# path Windows supports, so nothing can be truncated.
_MAX_PATH_CHARS = 32_767


@dataclass(frozen=True, slots=True)
class WindowInfo:
    pid: int
    app: str | None
    title: str


def resolve_window(hwnd: int) -> WindowInfo | None:
    """Returns None if the window no longer exists by the time we look."""
    pid = _window_pid(hwnd)
    if pid == 0:
        return None
    return WindowInfo(pid=pid, app=_process_image_name(pid), title=_window_title(hwnd))


def _window_pid(hwnd: int) -> int:
    pid = wintypes.DWORD(0)
    w.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return int(pid.value)


def _window_title(hwnd: int) -> str:
    # For windows owned by other processes, GetWindowTextW reads the caption
    # Windows stores internally instead of sending WM_GETTEXT, so a hung app
    # can't hang us here.
    length = int(w.GetWindowTextLengthW(hwnd))
    if length <= 0:
        return ""
    buffer = ctypes.create_unicode_buffer(length + 1)
    w.GetWindowTextW(hwnd, buffer, length + 1)
    return buffer.value


def _process_image_name(pid: int) -> str | None:
    # WIN32 PITFALL 4: some lookups legitimately fail.
    #
    # PROCESS_QUERY_LIMITED_INFORMATION is the weakest access right that allows
    # reading the image path. It succeeds against far more processes than
    # PROCESS_QUERY_INFORMATION, including same-user elevated ones, which is why
    # QueryFullProcessImageNameW is used rather than GetModuleFileNameEx (which
    # needs the stronger right plus PROCESS_VM_READ). Protected processes still
    # refuse with ERROR_ACCESS_DENIED. That is a normal outcome, not a crash:
    # record the pid and title we do have, with app = None.
    #
    # Known wrinkle, deliberately left for phase 2: packaged UWP apps (Calculator,
    # Settings, ...) report ApplicationFrameHost.exe as the foreground process,
    # because the visible frame window belongs to that host, not to the app.
    handle = w.OpenProcess(w.PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not handle:
        error = ctypes.get_last_error()
        level = logging.DEBUG if error == w.ERROR_ACCESS_DENIED else logging.WARNING
        log.log(level, "OpenProcess failed", extra={"pid": pid, "win32_error": error})
        return None
    try:
        size = wintypes.DWORD(_MAX_PATH_CHARS)
        buffer = ctypes.create_unicode_buffer(size.value)
        if not w.QueryFullProcessImageNameW(handle, 0, buffer, ctypes.byref(size)):
            log.warning(
                "QueryFullProcessImageNameW failed",
                extra={"pid": pid, "win32_error": ctypes.get_last_error()},
            )
            return None
        return ntpath.basename(buffer.value) or None
    finally:
        w.CloseHandle(handle)
