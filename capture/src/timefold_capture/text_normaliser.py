"""Turns raw text from other programs into what is stored and compared.

Safe first: text from other programs can hold broken Unicode, which neither JSON
nor SQLite accepts, and control characters, which search uses as its own marks.
Then stable: spacing that differs between two reads of the same page must not
make it look like new text.
"""

import hashlib
import re
import unicodedata

MAX_CHARS = 30_000

# What a password field shows: a run of dots. The field itself is skipped, but a
# browser's text of the page around it includes the dots, and with them the
# password's length.
_MASK = re.compile(r"[\N{BULLET}\N{BLACK CIRCLE}\N{ASTERISK OPERATOR}\N{MEDIUM BLACK CIRCLE}*]{3,}")
# Stands in the text where a picture is.
_PICTURE = "\N{OBJECT REPLACEMENT CHARACTER}"
_SPACES = re.compile(r"[^\S\n]+")


def normalise(raw: str) -> str:
    """Line breaks are kept, for reading; all other whitespace is collapsed."""
    # A lone surrogate becomes U+FFFD; a valid pair becomes its character.
    text = raw.encode("utf-16", "surrogatepass").decode("utf-16", "replace")
    text = unicodedata.normalize("NFC", text)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    # Control characters (Cc), and pictures.
    text = "".join(
        " " if (unicodedata.category(c) == "Cc" and c != "\n") or c == _PICTURE else c for c in text
    )
    text = _MASK.sub(" ", text)

    lines: list[str] = []
    for line in text.split("\n"):
        clean = _SPACES.sub(" ", line).strip()
        # A button's name and its label are often the same words twice in a row.
        if clean and (not lines or lines[-1] != clean):
            lines.append(clean)
    return "\n".join(lines)


def cap(text: str) -> tuple[str, bool]:
    """The text within the limit, and whether anything was cut."""
    return (text, False) if len(text) <= MAX_CHARS else (text[:MAX_CHARS], True)


def text_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()
