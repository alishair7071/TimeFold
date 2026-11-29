"""Icon extraction: pixel conversion, logo choice, and one real Windows icon."""

import os
import struct
import tempfile
import zlib
from pathlib import Path

from timefold_capture.app_icon import (
    ICON_SIZE,
    best_logo,
    bgra_to_rgba,
    encode_png,
    icon_png,
)

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def test_converts_premultiplied_bgra_to_straight_rgba() -> None:
    opaque = bytes((10, 20, 30, 255))
    half = bytes((64, 0, 128, 128))  # red at full strength, half transparent
    clear = bytes((0, 0, 0, 0))
    assert bgra_to_rgba(opaque) == bytes((30, 20, 10, 255))
    assert bgra_to_rgba(half) == bytes((255, 0, 127, 128))
    assert bgra_to_rgba(clear) == clear


def test_png_holds_exactly_the_pixels_given() -> None:
    rgba = bytes(range(16))
    png = encode_png(rgba, 2, 2)
    assert png.startswith(PNG_SIGNATURE)
    assert struct.unpack(">II", png[16:24]) == (2, 2)
    start = png.index(b"IDAT") + 4
    length = struct.unpack(">I", png[start - 8 : start - 4])[0]
    assert zlib.decompress(png[start : start + length]) == b"\0" + rgba[:8] + b"\0" + rgba[8:]


def test_prefers_an_unplated_logo_near_the_wanted_size() -> None:
    names = [
        "Logo.scale-200.png",
        "Logo.targetsize-16_altform-unplated.png",
        "Logo.targetsize-96_altform-unplated.png",
        "Logo.targetsize-64_altform-unplated_contrast-black.png",
    ]
    assert best_logo(names) == "Logo.targetsize-96_altform-unplated.png"
    assert best_logo(["Logo.scale-100.png", "Logo.scale-200.png"]) == "Logo.scale-200.png"
    assert best_logo([]) is None


def test_reads_the_icon_of_a_real_program() -> None:
    png = icon_png(Path(os.environ["SYSTEMROOT"]) / "explorer.exe")
    assert png is not None
    assert png.startswith(PNG_SIGNATURE)
    assert struct.unpack(">II", png[16:24]) == (ICON_SIZE, ICON_SIZE)


def test_a_missing_program_has_no_icon() -> None:
    assert icon_png(Path("C:/no/such/program.exe")) is None


def test_finds_a_packaged_apps_logo_and_never_leaves_the_package() -> None:
    with tempfile.TemporaryDirectory() as folder:
        _check_package(Path(folder))


def _check_package(tmp_path: Path) -> None:
    package = tmp_path / "package"
    (package / "Assets").mkdir(parents=True)
    png = encode_png(bytes(4), 1, 1)
    (package / "Assets" / "Logo.scale-200.png").write_bytes(png)
    (tmp_path / "outside.png").write_bytes(png)

    def manifest(logo: str) -> None:
        (package / "AppxManifest.xml").write_text(
            '<Package xmlns="urn:p"><Applications><Application Executable="app.exe">'
            f'<VisualElements Square44x44Logo="{logo}"/>'
            "</Application></Applications></Package>",
            encoding="utf-8",
        )

    manifest(r"Assets\Logo.png")
    assert icon_png(package / "app.exe") == png
    manifest(r"..\outside.png")
    assert icon_png(package / "app.exe") is None
