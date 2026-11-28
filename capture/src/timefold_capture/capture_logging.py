"""Structured JSON-lines logging: a rotating file, plus warnings on stderr.

Never stdout (see event_writer.py). Core forwards capture's stderr into its own
log, so warnings show up in both places; the file keeps the full INFO detail.
"""

import json
import logging
import sys
from logging.handlers import RotatingFileHandler

from timefold_capture.capture_config import CaptureConfig

# Attributes every LogRecord has. Anything else came from `extra=` and is logged.
_STANDARD_ATTRS = frozenset(logging.makeLogRecord({}).__dict__) | {"message", "asctime"}


class JsonLineFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry: dict[str, object] = {
            "ts": int(record.created * 1000),  # epoch ms UTC, matching everything else
            "level": record.levelname.lower(),
            "component": "capture",
            "logger": record.name,
            "thread": record.threadName,
            "msg": record.getMessage(),
        }
        for key, value in record.__dict__.items():
            if key not in _STANDARD_ATTRS:
                entry[key] = value
        if record.exc_info is not None:
            entry["exc"] = self.formatException(record.exc_info)
        return json.dumps(entry, ensure_ascii=False, default=str)


def configure_logging(config: CaptureConfig) -> None:
    config.log_file.parent.mkdir(parents=True, exist_ok=True)
    formatter = JsonLineFormatter()

    file_handler = RotatingFileHandler(
        config.log_file, maxBytes=5 * 1024 * 1024, backupCount=3, encoding="utf-8"
    )
    file_handler.setFormatter(formatter)
    file_handler.setLevel(config.log_level)

    # Make stderr UTF-8 too, so a non-ASCII window title in a warning can't
    # raise UnicodeEncodeError on a cp1252 pipe.
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")
    stderr_handler = logging.StreamHandler(sys.stderr)
    stderr_handler.setFormatter(formatter)
    stderr_handler.setLevel(logging.WARNING)

    root = logging.getLogger()
    root.setLevel(config.log_level)
    root.addHandler(file_handler)
    root.addHandler(stderr_handler)
