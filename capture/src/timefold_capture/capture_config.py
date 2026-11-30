"""Capture's configuration, parsed and validated once at startup from argv."""

import argparse
import logging
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True, slots=True)
class CaptureConfig:
    config_dir: Path
    log_level: int
    standalone: bool

    @property
    def log_file(self) -> Path:
        return self.config_dir / "logs" / "capture.log"


def parse_config(argv: list[str]) -> CaptureConfig:
    parser = argparse.ArgumentParser(
        prog="timefold_capture",
        description="Watch the foreground window and emit JSON Lines on stdout.",
    )
    parser.add_argument(
        "--config-dir",
        required=True,
        type=Path,
        help="Directory for capture's logs (core passes its data directory).",
    )
    parser.add_argument(
        "--log-level",
        default="INFO",
        choices=["DEBUG", "INFO", "WARNING", "ERROR"],
    )
    parser.add_argument(
        "--standalone",
        action="store_true",
        help="Record without waiting for a config on stdin. For trying capture in a "
        "terminal: nothing is excluded, not even password managers.",
    )
    args = parser.parse_args(argv)

    config_dir: Path = args.config_dir
    if not config_dir.is_absolute():
        parser.error("--config-dir must be an absolute path")
    return CaptureConfig(
        config_dir=config_dir,
        log_level=logging.getLevelNamesMapping()[args.log_level],
        standalone=args.standalone,
    )
