"""Entry point: python -m timefold_capture --config-dir <dir>

Thread layout:
  main             starts everything, then waits; owns shutdown
  event-pump       installs the WinEvent hooks and the hidden system-events
                   window, and runs the Win32 message loop
  idle-monitor     polls for keyboard/mouse inactivity every 5 s
  event-worker     resolves windows and writes events to stdout
  text-reader      talks to the text reader, a separate process (text_reader.py)
  control-reader   reads core's messages from stdin; EOF means the parent died

Nothing is hooked or recorded before core's first config message: until then
there is no telling which apps you excluded.

The pump is deliberately not on the main thread. GetMessageW blocks inside C,
where Python can't deliver Ctrl+C, so a pump on the main thread would make the
process un-interruptible from a terminal. The main thread instead waits in short
intervals, so KeyboardInterrupt arrives promptly.

Absolute imports only (no `from .x`): PyInstaller runs this file as a script,
where relative imports don't work.
"""

import logging
import sys
import threading
from pathlib import Path
from types import TracebackType

from timefold_capture.app_icon import icon_png
from timefold_capture.capture_config import parse_config
from timefold_capture.capture_logging import configure_logging
from timefold_capture.control_reader import ControlReader
from timefold_capture.event_pump import EventPump
from timefold_capture.event_worker import EventWorker
from timefold_capture.event_writer import EventWriter
from timefold_capture.idle_monitor import IdleMonitor
from timefold_capture.raw_signals import PresenceChanged, now_ms, signals
from timefold_capture.system_events_window import session_is_locked
from timefold_capture.text_reader import run_text_reader
from timefold_capture.text_reader_client import TextReaderClient

log = logging.getLogger("timefold_capture")

_HOOK_INSTALL_TIMEOUT_S = 5.0
_JOIN_TIMEOUT_S = 2.0


# Exit code of --print-icon when the program has no icon. Distinct from 1, a failure.
_EXIT_NO_ICON = 3


def print_icon(exe_path: str) -> int:
    """`--print-icon <exe>`: one PNG on stdout, then exit. Captures nothing."""
    png = icon_png(Path(exe_path))
    if png is None:
        return _EXIT_NO_ICON
    sys.stdout.buffer.write(png)
    return 0


def wait_for_config(control: ControlReader, stop: threading.Event) -> bool:
    """False if capture should end instead."""
    try:
        # In short waits, so that Ctrl+C arrives.
        while not control.configured.wait(0.5):
            pass
    except KeyboardInterrupt:
        return False
    return not stop.is_set()


def main() -> int:
    if sys.argv[1:] == ["--read-text"]:
        return run_text_reader()
    if len(sys.argv) == 3 and sys.argv[1] == "--print-icon":
        return print_icon(sys.argv[2])

    config = parse_config(sys.argv[1:])
    configure_logging(config)
    log.info("capture starting", extra={"config_dir": str(config.config_dir)})

    stop = threading.Event()
    crashed = threading.Event()

    def on_thread_crash(args: threading.ExceptHookArgs) -> None:
        # Any worker thread dying is fatal: capture is useless without all of
        # them. Log it, then let main shut down with a failure exit code, and
        # core will restart us.
        exc_info: tuple[type[BaseException], BaseException, TracebackType | None] | None = (
            (args.exc_type, args.exc_value, args.exc_traceback)
            if args.exc_value is not None
            else None
        )
        thread_name = args.thread.name if args.thread is not None else "?"
        log.critical("thread crashed", extra={"crashed_thread": thread_name}, exc_info=exc_info)
        crashed.set()
        stop.set()

    threading.excepthook = on_thread_crash

    started_at = now_ms()

    control = ControlReader(sys.stdin.fileno(), stop.set)
    control.start()
    if not config.standalone and not wait_for_config(control, stop):
        return 0

    # Lock notifications only report changes. If we start (or restart after a
    # crash) while the machine is locked, say so first, so the lock screen's
    # own focus event isn't counted as activity. Queued before the pump starts,
    # so it precedes the initial focus event.
    if session_is_locked():
        signals().put(PresenceChanged(kind="session_lock", ts=started_at))

    pump = EventPump()
    pump.start()
    try:
        pump.wait_until_installed(_HOOK_INSTALL_TIMEOUT_S)
    except (TimeoutError, OSError):
        log.exception("could not install hooks")
        return 1

    reader = TextReaderClient(stop)
    reader.start()
    worker = EventWorker(
        signals(),
        EventWriter(sys.stdout.buffer),
        stop,
        stop.set,
        reader,
    )
    worker.start()
    idle = IdleMonitor(stop, started_at)
    idle.start()

    try:
        while not stop.wait(0.5):
            if not pump.is_alive():
                log.error("message pump exited unexpectedly")
                crashed.set()
                break
    except KeyboardInterrupt:
        log.info("interrupted")
    finally:
        stop.set()
        pump.stop()
        pump.join(_JOIN_TIMEOUT_S)
        worker.join(_JOIN_TIMEOUT_S)
        idle.join(_JOIN_TIMEOUT_S)
        reader.join(_JOIN_TIMEOUT_S)

    log.info("capture stopped", extra={"crashed": crashed.is_set()})
    return 1 if crashed.is_set() else 0


if __name__ == "__main__":
    sys.exit(main())
