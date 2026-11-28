"""Entry point: python -m timefold_capture --config-dir <dir>

Thread layout:
  main             starts everything, then waits; owns shutdown
  foreground-pump  installs the hook and runs the Win32 message loop
  focus-worker     resolves windows and writes events to stdout
  parent-watchdog  blocks on stdin; EOF means the parent died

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
from types import TracebackType

from timefold_capture.capture_config import parse_config
from timefold_capture.capture_logging import configure_logging
from timefold_capture.event_writer import EventWriter
from timefold_capture.focus_worker import FocusWorker
from timefold_capture.foreground_hook import ForegroundHook, pending_changes
from timefold_capture.parent_watchdog import ParentWatchdog

log = logging.getLogger("timefold_capture")

_HOOK_INSTALL_TIMEOUT_S = 5.0
_JOIN_TIMEOUT_S = 2.0


def main() -> int:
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

    hook = ForegroundHook()
    hook.start()
    try:
        hook.wait_until_installed(_HOOK_INSTALL_TIMEOUT_S)
    except (TimeoutError, OSError):
        log.exception("could not install foreground hook")
        return 1

    worker = FocusWorker(pending_changes(), EventWriter(sys.stdout.buffer), stop, stop.set)
    worker.start()
    ParentWatchdog(sys.stdin.fileno(), stop.set).start()

    try:
        while not stop.wait(0.5):
            if not hook.is_alive():
                log.error("message pump exited unexpectedly")
                crashed.set()
                break
    except KeyboardInterrupt:
        log.info("interrupted")
    finally:
        stop.set()
        hook.stop()
        hook.join(_JOIN_TIMEOUT_S)
        worker.join(_JOIN_TIMEOUT_S)

    log.info("capture stopped", extra={"crashed": crashed.is_set()})
    return 1 if crashed.is_set() else 0


if __name__ == "__main__":
    sys.exit(main())
