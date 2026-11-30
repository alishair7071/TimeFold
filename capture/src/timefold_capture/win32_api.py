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
wtsapi32 = ctypes.WinDLL("wtsapi32", use_last_error=True)
gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)

# --- constants -------------------------------------------------------------

EVENT_SYSTEM_FOREGROUND = 0x0003
EVENT_OBJECT_NAMECHANGE = 0x800C
# NAMECHANGE fires for every accessible object (buttons, list items, tabs...).
# Only (OBJID_WINDOW, CHILDID_SELF) means "the window's own title".
OBJID_WINDOW = 0
CHILDID_SELF = 0
# Out-of-context: Windows delivers callbacks to *this* process through the
# hooking thread's message queue, instead of injecting a DLL into every process.
WINEVENT_OUTOFCONTEXT = 0x0000
PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
WM_QUIT = 0x0012
ERROR_ACCESS_DENIED = 5

# Session (lock/unlock) notifications, via WTSRegisterSessionNotification.
WM_WTSSESSION_CHANGE = 0x02B1
NOTIFY_FOR_THIS_SESSION = 0
WTS_SESSION_LOCK = 0x7
WTS_SESSION_UNLOCK = 0x8

# Power notifications, broadcast to every top-level window.
WM_POWERBROADCAST = 0x0218
PBT_APMSUSPEND = 0x4
# Sent on every resume, including unattended ones (a scheduled wake). The
# "user is here" variant, PBT_APMRESUMESUSPEND, is not sent for those.
PBT_APMRESUMEAUTOMATIC = 0x12

# DrawIconEx, for reading app icons.
DI_MASK = 0x1
DI_NORMAL = 0x3

# WTSQuerySessionInformationW, to read the lock state at startup.
WTS_CURRENT_SERVER_HANDLE = None
WTS_CURRENT_SESSION = 0xFFFFFFFF
WTS_SESSION_INFO_EX = 25  # WTS_INFO_CLASS.WTSSessionInfoEx
WTS_SESSIONSTATE_LOCK = 0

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

LRESULT = wintypes.LPARAM  # pointer-sized signed integer, as in the headers

# LRESULT CALLBACK WindowProc(HWND, UINT, WPARAM, LPARAM)
WNDPROC = ctypes.WINFUNCTYPE(
    LRESULT, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM
)

# BOOL CALLBACK EnumChildProc(HWND, LPARAM)
WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)


class WNDCLASSW(ctypes.Structure):
    _fields_ = [
        ("style", wintypes.UINT),
        ("lpfnWndProc", WNDPROC),
        ("cbClsExtra", ctypes.c_int),
        ("cbWndExtra", ctypes.c_int),
        ("hInstance", wintypes.HINSTANCE),
        ("hIcon", wintypes.HICON),
        ("hCursor", wintypes.HANDLE),
        ("hbrBackground", wintypes.HBRUSH),
        ("lpszMenuName", wintypes.LPCWSTR),
        ("lpszClassName", wintypes.LPCWSTR),
    ]


class LASTINPUTINFO(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.UINT), ("dwTime", wintypes.DWORD)]


class BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [
        ("biSize", wintypes.DWORD),
        ("biWidth", wintypes.LONG),
        ("biHeight", wintypes.LONG),
        ("biPlanes", wintypes.WORD),
        ("biBitCount", wintypes.WORD),
        ("biCompression", wintypes.DWORD),
        ("biSizeImage", wintypes.DWORD),
        ("biXPelsPerMeter", wintypes.LONG),
        ("biYPelsPerMeter", wintypes.LONG),
        ("biClrUsed", wintypes.DWORD),
        ("biClrImportant", wintypes.DWORD),
    ]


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

GetWindowRect = user32.GetWindowRect
GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
GetWindowRect.restype = wintypes.BOOL

GetWindowThreadProcessId = user32.GetWindowThreadProcessId
GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
GetWindowThreadProcessId.restype = wintypes.DWORD

RegisterClassW = user32.RegisterClassW
RegisterClassW.argtypes = [ctypes.POINTER(WNDCLASSW)]
RegisterClassW.restype = wintypes.ATOM

UnregisterClassW = user32.UnregisterClassW
UnregisterClassW.argtypes = [wintypes.LPCWSTR, wintypes.HINSTANCE]
UnregisterClassW.restype = wintypes.BOOL

CreateWindowExW = user32.CreateWindowExW
CreateWindowExW.argtypes = [
    wintypes.DWORD,  # dwExStyle
    wintypes.LPCWSTR,  # lpClassName
    wintypes.LPCWSTR,  # lpWindowName
    wintypes.DWORD,  # dwStyle
    ctypes.c_int,  # X
    ctypes.c_int,  # Y
    ctypes.c_int,  # nWidth
    ctypes.c_int,  # nHeight
    wintypes.HWND,  # hWndParent: NULL = top-level
    wintypes.HMENU,
    wintypes.HINSTANCE,
    wintypes.LPVOID,
]
CreateWindowExW.restype = wintypes.HWND

DestroyWindow = user32.DestroyWindow
DestroyWindow.argtypes = [wintypes.HWND]
DestroyWindow.restype = wintypes.BOOL

DefWindowProcW = user32.DefWindowProcW
DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
DefWindowProcW.restype = LRESULT

EnumChildWindows = user32.EnumChildWindows
EnumChildWindows.argtypes = [wintypes.HWND, WNDENUMPROC, wintypes.LPARAM]
EnumChildWindows.restype = wintypes.BOOL

GetLastInputInfo = user32.GetLastInputInfo
GetLastInputInfo.argtypes = [ctypes.POINTER(LASTINPUTINFO)]
GetLastInputInfo.restype = wintypes.BOOL

PrivateExtractIconsW = user32.PrivateExtractIconsW
PrivateExtractIconsW.argtypes = [
    wintypes.LPCWSTR,  # file
    ctypes.c_int,  # index of the first icon
    ctypes.c_int,  # width
    ctypes.c_int,  # height
    ctypes.POINTER(wintypes.HICON),  # out: icon handles
    ctypes.POINTER(wintypes.UINT),  # out: resource ids, may be NULL
    wintypes.UINT,  # how many
    wintypes.UINT,  # flags
]
PrivateExtractIconsW.restype = wintypes.UINT

DestroyIcon = user32.DestroyIcon
DestroyIcon.argtypes = [wintypes.HICON]
DestroyIcon.restype = wintypes.BOOL

DrawIconEx = user32.DrawIconEx
DrawIconEx.argtypes = [
    wintypes.HDC,
    ctypes.c_int,  # x
    ctypes.c_int,  # y
    wintypes.HICON,
    ctypes.c_int,  # width
    ctypes.c_int,  # height
    wintypes.UINT,  # animation frame
    wintypes.HBRUSH,
    wintypes.UINT,  # DI_* flags
]
DrawIconEx.restype = wintypes.BOOL

# --- gdi32 -----------------------------------------------------------------

CreateCompatibleDC = gdi32.CreateCompatibleDC
CreateCompatibleDC.argtypes = [wintypes.HDC]
CreateCompatibleDC.restype = wintypes.HDC

DeleteDC = gdi32.DeleteDC
DeleteDC.argtypes = [wintypes.HDC]
DeleteDC.restype = wintypes.BOOL

CreateDIBSection = gdi32.CreateDIBSection
CreateDIBSection.argtypes = [
    wintypes.HDC,
    ctypes.POINTER(BITMAPINFOHEADER),
    wintypes.UINT,
    ctypes.POINTER(ctypes.c_void_p),  # out: the pixels
    wintypes.HANDLE,
    wintypes.DWORD,
]
CreateDIBSection.restype = wintypes.HBITMAP

SelectObject = gdi32.SelectObject
SelectObject.argtypes = [wintypes.HDC, wintypes.HGDIOBJ]
SelectObject.restype = wintypes.HGDIOBJ

DeleteObject = gdi32.DeleteObject
DeleteObject.argtypes = [wintypes.HGDIOBJ]
DeleteObject.restype = wintypes.BOOL

GdiFlush = gdi32.GdiFlush
GdiFlush.argtypes = []
GdiFlush.restype = wintypes.BOOL

# --- wtsapi32 --------------------------------------------------------------

WTSRegisterSessionNotification = wtsapi32.WTSRegisterSessionNotification
WTSRegisterSessionNotification.argtypes = [wintypes.HWND, wintypes.DWORD]
WTSRegisterSessionNotification.restype = wintypes.BOOL

WTSUnRegisterSessionNotification = wtsapi32.WTSUnRegisterSessionNotification
WTSUnRegisterSessionNotification.argtypes = [wintypes.HWND]
WTSUnRegisterSessionNotification.restype = wintypes.BOOL

WTSQuerySessionInformationW = wtsapi32.WTSQuerySessionInformationW
WTSQuerySessionInformationW.argtypes = [
    wintypes.HANDLE,  # hServer
    wintypes.DWORD,  # SessionId
    ctypes.c_int,  # WTSInfoClass
    ctypes.POINTER(ctypes.c_void_p),  # out: buffer, freed with WTSFreeMemory
    ctypes.POINTER(wintypes.DWORD),  # out: bytes returned
]
WTSQuerySessionInformationW.restype = wintypes.BOOL

WTSFreeMemory = wtsapi32.WTSFreeMemory
WTSFreeMemory.argtypes = [ctypes.c_void_p]
WTSFreeMemory.restype = None

# --- kernel32 --------------------------------------------------------------

GetModuleHandleW = kernel32.GetModuleHandleW
GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
GetModuleHandleW.restype = wintypes.HMODULE

# A 32-bit millisecond counter since boot. It wraps to 0 every 2**32 ms
# (about 49.7 days); see idle_monitor.py for why that matters.
GetTickCount = kernel32.GetTickCount
GetTickCount.argtypes = []
GetTickCount.restype = wintypes.DWORD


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
