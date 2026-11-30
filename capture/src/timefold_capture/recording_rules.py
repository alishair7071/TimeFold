"""What core last said to record (ConfigControl), as questions the worker asks."""

from timefold_contracts import ConfigControl

from timefold_capture.unread_apps import is_readable


class RecordingRules:
    def __init__(self, config: ConfigControl | None = None) -> None:
        # Before the first config nothing is recorded at all (see __main__.py), so
        # these values only ever matter for --standalone and tests.
        self._excluded = frozenset(config.excluded_apps if config else ())
        self.text_reading = config.text_reading if config else True
        self.pause_on_lock = config.pause_on_lock if config else True

    def is_private(self, app: str | None) -> bool:
        """You asked not to record this app: only that a private app was in front."""
        return app is not None and app.lower() in self._excluded

    def may_read(self, app: str | None, title: str) -> bool:
        return self.text_reading and not self.is_private(app) and is_readable(app, title)
