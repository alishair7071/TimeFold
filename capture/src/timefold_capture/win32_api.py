"""ctypes declarations for the handful of Win32 functions capture calls.

Why ctypes and not pywin32: ctypes ships with Python, so there is no version
question about which pywin32 release wraps which function, and every call here
is spelled exactly as in Microsoft's documentation.

Declaring `argtypes` and `restype` for every function is not optional. Without
them ctypes guesses that every argument and return value is a C int. On 64-bit
Windows, handles are 64 bits wide, so an undeclared HWND gets silently truncated
and calls fail in ways that look like random bugs.

`use_last_error=True` makes ctypes save the thread's GetLastError() value right
after each call, readable via ctypes.get_last_error(). Reading it later through
kernel32.GetLastError would see values clobbered by Python's own API calls.
"""

import ctypes
from ctypes import wintypes

user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

# --- constants -------------------------------------------------------------

EVENT_SYSTEM_FOREGROUND = 0x0003
# Out-of-context: Windows delivers callbacks to *this* process through the
# hooking thread's message queue, instead of injecting a DLL into every process.
WINEVENT_OUTOFCONTEXT = 0x0000
PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
WM_QUIT = 0x0012
ERROR_ACCESS_DENIED = 5

# --- types -----------------------------------------------------------------

HWINEVENTHOOK = wintypes.HANDLE

# void CALLBACK WinEventProc(HWINEVENTHOOK, DWORD event, HWND, LONG idObject,
#                            LONG idChild, DWORD idEventThread, DWORD dwmsEventTime)
# WINFUNCTYPE (not CFUNCTYPE) selects the stdcall convention Win32 callbacks use.
WINEVENTPROC = ctypes.WINFUNCTYPE(
    None,
    HWINEVENTHOOK,
    wintypes.DWORD,
    wintypes.HWND,
    wintypes.LONG,
    wintypes.LONG,
    wintypes.DWORD,
    wintypes.DWORD,
)

# --- user32 ----------------------------------------------------------------

SetWinEventHook = user32.SetWinEventHook
SetWinEventHook.argtypes = [
    wintypes.DWORD,  # eventMin
    wintypes.DWORD,  # eventMax
    wintypes.HMODULE,  # hmodWinEventProc: NULL for out-of-context hooks
    WINEVENTPROC,  # pfnWinEventProc
    wintypes.DWORD,  # idProcess: 0 = all processes
    wintypes.DWORD,  # idThread: 0 = all threads
    wintypes.DWORD,  # dwFlags
]
SetWinEventHook.restype = HWINEVENTHOOK

UnhookWinEvent = user32.UnhookWinEvent
UnhookWinEvent.argtypes = [HWINEVENTHOOK]
UnhookWinEvent.restype = wintypes.BOOL

GetMessageW = user32.GetMessageW
GetMessageW.argtypes = [ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT]
# BOOL in the header, but it really returns -1 on error, 0 on WM_QUIT, else nonzero.
GetMessageW.restype = ctypes.c_int

TranslateMessage = user32.TranslateMessage
TranslateMessage.argtypes = [ctypes.POINTER(wintypes.MSG)]
TranslateMessage.restype = wintypes.BOOL

DispatchMessageW = user32.DispatchMessageW
DispatchMessageW.argtypes = [ctypes.POINTER(wintypes.MSG)]
DispatchMessageW.restype = wintypes.LPARAM

PostThreadMessageW = user32.PostThreadMessageW
PostThreadMessageW.argtypes = [wintypes.DWORD, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
PostThreadMessageW.restype = wintypes.BOOL

GetForegroundWindow = user32.GetForegroundWindow
GetForegroundWindow.argtypes = []
GetForegroundWindow.restype = wintypes.HWND

GetWindowTextLengthW = user32.GetWindowTextLengthW
GetWindowTextLengthW.argtypes = [wintypes.HWND]
GetWindowTextLengthW.restype = ctypes.c_int

GetWindowTextW = user32.GetWindowTextW
GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
GetWindowTextW.restype = ctypes.c_int

GetWindowThreadProcessId = user32.GetWindowThreadProcessId
GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
GetWindowThreadProcessId.restype = wintypes.DWORD

# --- kernel32 --------------------------------------------------------------

GetCurrentThreadId = kernel32.GetCurrentThreadId
GetCurrentThreadId.argtypes = []
GetCurrentThreadId.restype = wintypes.DWORD

OpenProcess = kernel32.OpenProcess
OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
OpenProcess.restype = wintypes.HANDLE

QueryFullProcessImageNameW = kernel32.QueryFullProcessImageNameW
QueryFullProcessImageNameW.argtypes = [
    wintypes.HANDLE,
    wintypes.DWORD,  # dwFlags: 0 = Win32 path format
    wintypes.LPWSTR,
    ctypes.POINTER(wintypes.DWORD),  # in: buffer size, out: chars written
]
QueryFullProcessImageNameW.restype = wintypes.BOOL

CloseHandle = kernel32.CloseHandle
CloseHandle.argtypes = [wintypes.HANDLE]
CloseHandle.restype = wintypes.BOOL
