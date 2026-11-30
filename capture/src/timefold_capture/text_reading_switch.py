"""The "pause reading text" switch, as seen by capture: a file core creates.

Checked right before every read, and again before a text is sent, so a pause
takes effect at once and survives restarts of everything.
"""

from pathlib import Path

_PAUSE_FILE = "text-reading-paused"


class TextReadingSwitch:
    def __init__(self, config_dir: Path) -> None:
        self._file = config_dir / _PAUSE_FILE

    @property
    def paused(self) -> bool:
        return self._file.exists()
