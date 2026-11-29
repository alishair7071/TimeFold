"""Turns a window handle into (pid, executable, title).

Runs on the event worker thread, never in a hook callback: these calls cross
into other processes' state and can take milliseconds.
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

_UWP_FRAME_HOST = "applicationframehost.exe"


@dataclass(frozen=True, slots=True)
class WindowInfo:
    pid: int
    app: str | None  # file name, e.g. "chrome.exe"
    exe_path: str | None  # full path
    title: str


def resolve_window(hwnd: int) -> WindowInfo | None:
    """Returns None if the window no longer exists by the time we look."""
    pid = _window_pid(hwnd)
    if pid == 0:
        return None
    exe_path = _process_image_path(pid)

    # UWP apps (Calculator, Settings, Photos ...) don't own their visible window.
    # The frame belongs to ApplicationFrameHost.exe, and the app's own window
    # is a child inside it, owned by the real process. Find that child.
    if exe_path is not None and ntpath.basename(exe_path).lower() == _UWP_FRAME_HOST:
        app_pid = _uwp_app_pid(hwnd, pid)
        if app_pid is not None:
            pid = app_pid
            exe_path = _process_image_path(app_pid)
        # Not found: the app is still starting and its window isn't inside the
        # frame yet. Report the frame host for now. Its title changes as soon as
        # the app loads, and the event worker then re-resolves, sees a different
        # process, and sends a corrected focus event.

    # The title always comes from the frame: it's the caption you see.
    return WindowInfo(
        pid=pid,
        app=ntpath.basename(exe_path) if exe_path else None,
        exe_path=exe_path or None,
        title=_window_title(hwnd),
    )


def _uwp_app_pid(frame: int, frame_pid: int) -> int | None:
    """The pid of the first child window not owned by the frame host itself."""
    found: list[int] = []

    def on_child(child: int | None, _lparam: int) -> bool:
        # Called synchronously by EnumChildWindows, on this thread. Must not
        # raise into Win32 (same rule as the hook callback), so failures count
        # as "keep looking".
        try:
            if child:
                child_pid = _window_pid(child)
                if child_pid not in (0, frame_pid):
                    found.append(child_pid)
                    return False  # stop enumerating
        except BaseException:  # noqa: BLE001
            log.debug("child window vanished during enumeration")
        return True

    # A local callback object is fine here, unlike the hook's (PITFALL 2):
    # EnumChildWindows calls it only until it returns, so it can't outlive this frame.
    callback = w.WNDENUMPROC(on_child)
    w.EnumChildWindows(frame, callback, 0)
    return found[0] if found else None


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


def _process_image_path(pid: int) -> str | None:
    # WIN32 PITFALL 4: some lookups legitimately fail.
    #
    # PROCESS_QUERY_LIMITED_INFORMATION is the weakest access right that allows
    # reading the image path. It succeeds against far more processes than
    # PROCESS_QUERY_INFORMATION, including same-user elevated ones, which is why
    # QueryFullProcessImageNameW is used rather than GetModuleFileNameEx (which
    # needs the stronger right plus PROCESS_VM_READ). Protected processes still
    # refuse with ERROR_ACCESS_DENIED. That is a normal outcome, not a crash:
    # record the pid and title we do have, with no executable.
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
        return buffer.value or None
    finally:
        w.CloseHandle(handle)
