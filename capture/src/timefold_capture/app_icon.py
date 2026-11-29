"""Reads an application's own icon from disk, as PNG.

Not part of capturing: core runs `timefold_capture --print-icon <exe>` as a
separate, short-lived process, so the event stream on the long-running process's
stdout is never mixed with image data. It lives in this package because this is
where Win32 is. Nothing is ever downloaded.

Two sources, in order:
1. The icon inside the .exe, which is what Explorer and the taskbar show.
2. For packaged (Store) apps, whose .exe usually has none: the logo image named
   in the package's AppxManifest.xml.
"""

import ctypes
import logging
import re
import struct
import xml.etree.ElementTree as ET
import zlib
from ctypes import wintypes
from pathlib import Path

from timefold_capture import win32_api as w

log = logging.getLogger(__name__)

# Drawn at up to 36 px, so this stays sharp on a 150% display.
ICON_SIZE = 64

_MANIFEST = "AppxManifest.xml"
_MAX_FILE_BYTES = 1_000_000
_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def icon_png(exe_path: Path) -> bytes | None:
    """The app's icon as PNG, or None if it has none."""
    return _icon_from_exe(exe_path) or _icon_from_package(exe_path)


# --- 1. the icon inside the .exe --------------------------------------------


def _icon_from_exe(exe_path: Path) -> bytes | None:
    icon = wintypes.HICON()
    found = w.PrivateExtractIconsW(
        str(exe_path), 0, ICON_SIZE, ICON_SIZE, ctypes.byref(icon), None, 1, 0
    )
    # 0: no icon. 0xFFFFFFFF: the file could not be read.
    if found != 1 or not icon:
        return None
    try:
        return _png_from_icon(icon)
    finally:
        w.DestroyIcon(icon)


def _png_from_icon(icon: wintypes.HICON) -> bytes | None:
    colour = _draw(icon, w.DI_NORMAL)
    if colour is None:
        return None
    if not any(colour[3::4]):
        # An old icon with no alpha channel: drawing it leaves alpha at 0
        # everywhere. Its mask says what is visible: black is, white isn't.
        mask = _draw(icon, w.DI_MASK)
        if mask is None:
            return None
        for i in range(0, len(colour), 4):
            colour[i + 3] = 0 if mask[i] else 255
    return encode_png(bgra_to_rgba(colour), ICON_SIZE, ICON_SIZE)


def _draw(icon: wintypes.HICON, flags: int) -> bytearray | None:
    """The icon drawn on a transparent square, as premultiplied BGRA."""
    header = w.BITMAPINFOHEADER()
    header.biSize = ctypes.sizeof(w.BITMAPINFOHEADER)
    header.biWidth = ICON_SIZE
    header.biHeight = -ICON_SIZE  # negative: first row is the top one
    header.biPlanes = 1
    header.biBitCount = 32

    dc = w.CreateCompatibleDC(None)
    if not dc:
        return None
    bits = ctypes.c_void_p()
    bitmap = w.CreateDIBSection(dc, ctypes.byref(header), 0, ctypes.byref(bits), None, 0)
    if not bitmap or bits.value is None:
        w.DeleteDC(dc)
        return None
    try:
        previous = w.SelectObject(dc, bitmap)
        drawn = w.DrawIconEx(dc, 0, 0, icon, ICON_SIZE, ICON_SIZE, 0, None, flags)
        w.GdiFlush()  # GDI batches calls; the memory isn't final until flushed
        pixels = bytearray(ctypes.string_at(bits.value, ICON_SIZE * ICON_SIZE * 4))
        w.SelectObject(dc, previous)
        return pixels if drawn else None
    finally:
        w.DeleteObject(bitmap)
        w.DeleteDC(dc)


def bgra_to_rgba(pixels: bytes | bytearray) -> bytes:
    """Windows' premultiplied BGRA to the straight RGBA that PNG stores."""
    out = bytearray(len(pixels))
    for i in range(0, len(pixels), 4):
        blue, green, red, alpha = pixels[i : i + 4]
        if 0 < alpha < 255:
            red, green, blue = (min(255, c * 255 // alpha) for c in (red, green, blue))
        out[i : i + 4] = bytes((red, green, blue, alpha))
    return bytes(out)


def encode_png(rgba: bytes, width: int, height: int) -> bytes:
    """A minimal PNG encoder, so capture needs no imaging library."""

    def chunk(kind: bytes, data: bytes) -> bytes:
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    stride = width * 4
    # Every row starts with its filter type; 0 means unfiltered.
    rows = b"".join(b"\x00" + rgba[y * stride : (y + 1) * stride] for y in range(height))
    header = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)  # 8-bit RGBA
    return (
        _PNG_SIGNATURE
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(rows, 9))
        + chunk(b"IEND", b"")
    )


# --- 2. the logo of a packaged app ------------------------------------------


def _icon_from_package(exe_path: Path) -> bytes | None:
    # Usually next to the .exe, sometimes a folder or two above it.
    for folder in list(exe_path.parents)[:3]:
        try:
            if (folder / _MANIFEST).is_file():
                return _package_logo(folder, exe_path.name)
        except (OSError, ET.ParseError) as error:
            # Some package folders can't be read. That means no icon, not a crash.
            log.info("could not read package logo", extra={"error": str(error)})
            return None
    return None


def _package_logo(folder: Path, exe_name: str) -> bytes | None:
    manifest = _read_small(folder / _MANIFEST)
    logo = _logo_in_manifest(manifest, exe_name) if manifest is not None else None
    if logo is None:
        return None
    # The logo must be inside the package, whatever the manifest says.
    base = (folder / logo).resolve()
    if not base.is_relative_to(folder.resolve()):
        return None
    # The manifest names "Logo.png"; the files are Logo.scale-200.png,
    # Logo.targetsize-48_altform-unplated.png and so on.
    best = best_logo([path.name for path in base.parent.glob(f"{base.stem}*{base.suffix}")])
    image = _read_small(base.parent / best) if best is not None else None
    return image if image is not None and image.startswith(_PNG_SIGNATURE) else None


def _read_small(path: Path) -> bytes | None:
    return path.read_bytes() if path.stat().st_size <= _MAX_FILE_BYTES else None


def _logo_in_manifest(xml: bytes, exe_name: str) -> str | None:
    """The small logo of the application that `exe_name` belongs to."""
    if b"<!ENTITY" in xml:  # never in a real manifest; refuse entity expansion
        return None
    logos: list[tuple[bool, str]] = []
    for application in ET.fromstring(xml).iter():
        if not application.tag.endswith("}Application"):
            continue
        executable = application.get("Executable", "").replace("/", "\\").rsplit("\\", 1)[-1]
        for element in application.iter():
            logo = element.get("Square44x44Logo")
            if logo is not None:
                logos.append((executable.lower() == exe_name.lower(), logo))
    # The matching application if there is one, else the package's first.
    logos.sort(key=lambda entry: not entry[0])
    return logos[0][1].replace("\\", "/") if logos else None


def best_logo(names: list[str]) -> str | None:
    """The variant closest to ICON_SIZE, without the coloured plate if possible."""

    def score(name: str) -> tuple[bool, bool, int]:
        target = re.search(r"targetsize-(\d+)", name, re.IGNORECASE)
        scale = re.search(r"scale-(\d+)", name, re.IGNORECASE)
        size = int(target[1]) if target else 44 * int(scale[1]) // 100 if scale else 44
        return ("unplated" not in name.lower(), size < ICON_SIZE, abs(size - ICON_SIZE))

    usable = [name for name in names if "contrast-" not in name.lower()]
    return min(usable, key=score, default=None)
