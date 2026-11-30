"""What is never read, built in. Sessions and titles are still recorded.

KNOWN GAPS, deliberately not guessed at:
- Chrome Incognito. Its window title looks like any other. Only a toolbar button
  differs, by a translated name and an internal class name, which can change
  with any update or language. (Also Brave, Opera and other Chromium browsers.)
- Firefox private windows: not verified on a machine with Firefox installed.
"""

# Password managers; and TimeFold itself, whose search results would otherwise
# be captured and found again by the next search.
UNREAD_APPS = frozenset(
    {"1password.exe", "bitwarden.exe", "keepass.exe", "keepassxc.exe", "timefold.exe"}
)

# Edge puts this in the window title, untranslated.
_EDGE = "msedge.exe"
_EDGE_PRIVATE_MARK = "[InPrivate]"


def is_readable(app: str | None, title: str) -> bool:
    # No name means Windows wouldn't let us look at the process. Reading it would
    # fail anyway, and it can't be checked against the list.
    if app is None or app.lower() in UNREAD_APPS:
        return False
    return not (app.lower() == _EDGE and _EDGE_PRIVATE_MARK in title)
