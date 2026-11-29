"""A hidden window that receives lock/unlock and sleep/wake notifications.

Windows delivers both as window messages, so capture needs a window:
- WM_WTSSESSION_CHANGE, after WTSRegisterSessionNotification, for lock/unlock.
- WM_POWERBROADCAST for suspend/resume. It is broadcast to top-level windows.

WIN32 PITFALL 5: this must be a real TOP-LEVEL window, not a message-only one.
A message-only window (parent HWND_MESSAGE) is the usual choice for an
invisible window, but it never receives broadcast messages, so
WM_POWERBROADCAST would silently never arrive. This window has no parent and
is simply never shown: no taskbar button, nothing on screen.

The window belongs to the thread that creates it, and its messages arrive only
while that thread pumps. So it is created and destroyed on the pump thread
(event_pump.py), next to the WinEvent hooks.
"""

import ctypes
import logging
from ctypes import wintypes

from timefold_capture import win32_api as w
from timefold_capture.raw_signals import (
    PresenceChanged,
    PresenceKind,
    now_ms,
    record_callback_failure,
    signals,
)

log = logging.getLogger(__name__)

_CLASS_NAME = "TimeFoldCaptureSystemEvents"

_SESSION_KINDS: dict[int, PresenceKind] = {
    w.WTS_SESSION_LOCK: "session_lock",
    w.WTS_SESSION_UNLOCK: "session_unlock",
}
_POWER_KINDS: dict[int, PresenceKind] = {
    w.PBT_APMSUSPEND: "system_suspend",
    w.PBT_APMRESUMEAUTOMATIC: "system_resume",
}


def _window_proc(hwnd: int | None, msg: int, wparam: int, lparam: int) -> int:
    # Same rules as the WinEvent callback (event_pump.py): fast, and never
    # raise into Win32. It only enqueues.
    try:
        if msg == w.WM_POWERBROADCAST:
            power_kind = _POWER_KINDS.get(wparam)
            if power_kind is not None:
                signals().put(PresenceChanged(kind=power_kind, ts=now_ms()))
            # Windows waits for this reply before it sleeps, so answer at once.
            return 1  # TRUE: processed
        if msg == w.WM_WTSSESSION_CHANGE:
            session_kind = _SESSION_KINDS.get(wparam)
            if session_kind is not None:
                signals().put(PresenceChanged(kind=session_kind, ts=now_ms()))
        return int(w.DefWindowProcW(hwnd, msg, wparam, lparam))
    except BaseException:  # noqa: BLE001
        record_callback_failure()
        return 0


# Module level for the same reason as the WinEvent callback: Windows keeps a raw
# pointer to it for as long as the window class exists. See WIN32 PITFALL 2.
_WNDPROC = w.WNDPROC(_window_proc)


class SystemEventsWindow:
    """Create and destroy on the pump thread."""

    def __init__(self) -> None:
        self._hwnd: int | None = None
        self._hinstance = w.GetModuleHandleW(None)
        self._registered_sessions = False

    def create(self) -> None:
        window_class = w.WNDCLASSW()
        window_class.lpfnWndProc = _WNDPROC
        window_class.hInstance = self._hinstance
        window_class.lpszClassName = _CLASS_NAME
        if not w.RegisterClassW(ctypes.byref(window_class)):
            raise ctypes.WinError(ctypes.get_last_error())

        hwnd = w.CreateWindowExW(
            0, _CLASS_NAME, "TimeFold capture", 0, 0, 0, 0, 0, None, None, self._hinstance, None
        )
        if not hwnd:
            error = ctypes.get_last_error()
            w.UnregisterClassW(_CLASS_NAME, self._hinstance)
            raise ctypes.WinError(error)
        self._hwnd = hwnd

        # Can fail very early at boot, before the session manager is ready.
        # Capture then runs without lock/unlock events rather than not at all;
        # idle detection still covers a locked, untouched machine after 60 s.
        if w.WTSRegisterSessionNotification(hwnd, w.NOTIFY_FOR_THIS_SESSION):
            self._registered_sessions = True
        else:
            log.error(
                "WTSRegisterSessionNotification failed; lock/unlock won't be recorded",
                extra={"win32_error": ctypes.get_last_error()},
            )

    def destroy(self) -> None:
        if self._hwnd is None:
            return
        if self._registered_sessions:
            w.WTSUnRegisterSessionNotification(self._hwnd)
        w.DestroyWindow(self._hwnd)
        w.UnregisterClassW(_CLASS_NAME, self._hinstance)
        self._hwnd = None


def session_is_locked() -> bool:
    """Whether the session is locked right now. Read once at startup.

    Lock/unlock notifications only report changes. If capture (re)starts while
    the machine is locked, nothing would say so, and the lock screen's focus
    would be counted as activity. False when the state can't be read.
    """
    buffer = ctypes.c_void_p()
    size = wintypes.DWORD()
    if not w.WTSQuerySessionInformationW(
        w.WTS_CURRENT_SERVER_HANDLE,
        w.WTS_CURRENT_SESSION,
        w.WTS_SESSION_INFO_EX,
        ctypes.byref(buffer),
        ctypes.byref(size),
    ):
        log.warning(
            "could not read session lock state", extra={"win32_error": ctypes.get_last_error()}
        )
        return False
    try:
        # WTSINFOEXW is { DWORD Level; union { WTSINFOEX_LEVEL1_W } Data; }.
        # The union holds LARGE_INTEGERs, so it is 8-byte aligned and starts at
        # offset 8. LEVEL1 begins SessionId (4), SessionState (4), SessionFlags
        # (4): SessionFlags is at 8 + 8 = 16. Only that field is read, rather
        # than declaring the whole 200-byte structure.
        if buffer.value is None or size.value < 20:
            return False
        flags = ctypes.c_long.from_address(buffer.value + 16).value
        # (Windows 7 reported these two values swapped; TimeFold needs Windows 10.)
        return flags == w.WTS_SESSIONSTATE_LOCK
    finally:
        w.WTSFreeMemory(buffer)
