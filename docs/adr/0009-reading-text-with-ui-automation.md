# 9. Reading text with UI Automation, in a separate process

**Status:** accepted (phase 4)

## Context

To find a moment by what was on screen, TimeFold needs the text of the window in front. Windows offers it through UI Automation, the interface screen readers use.

| Option                        | Good                                                    | Bad                                                                                |
| ----------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **A. UI Automation** (chosen) | Real text, no recognition errors, 50 to 150 ms per read | Some apps expose little. Calls into a frozen app block, and can't be interrupted   |
| **B. Screenshots and OCR**    | Works for everything visible                            | Costs far more CPU and disk, makes mistakes, and needs screenshots (a later phase) |

## Decisions

1. **A child process reads** (`--read-text`), and capture kills it after 1.5 s without an answer. A hung app can't touch focus and title capture. The child exits when its stdin closes, on a thread that still runs while a call is blocked.
2. **Only what is visible.** Measured, not assumed:
   - `DocumentRange` returns the whole page, including what is scrolled away. Not used.
   - `GetVisibleRanges` is right in Notepad. In Chrome it returns nothing, and took **22 seconds** to do so on a large page. Never called on Chromium.
   - For Chromium: the text between two screen points, each checked to be on text that is shown. Also right on a page with 24,000 elements.
   - Otherwise: a walk over visible elements, one at a time with cached properties. Fetching all children at once is a single call of up to **45 seconds** that nothing can stop.
3. **Priming.** Chromium builds its tree only once asked, so a page is asked twice before its first real read.
4. **Only the document**, where there is one. A browser's toolbar holds the titles of all open tabs.
5. **The page is checked again after reading.** If the window or title changed meanwhile, the text is thrown away.
6. **A pause is a file** in the data directory, so it outlives restarts of everything.

## Known gaps

- **Chrome Incognito is read.** Nothing reliable tells it apart: the window title is the same, and only a toolbar button differs, by a translated name and an internal class name. The same goes for Brave and other Chromium browsers. Edge InPrivate is skipped: Edge says so in its title.
- **Firefox private windows** are not handled; not verified on a machine with Firefox.
- **A password you choose to show** is ordinary text to Windows and can't be told apart. Password fields themselves are never read, and runs of dots are removed.
- **VS Code's editor** isn't readable. It exposes its text only in screen-reader mode, which changes how the editor behaves, so TimeFold doesn't switch it on.
- **Windows running as administrator** can't be read.
- **A title that never settles** is never read: the title at reading time has to match.
- **The text is stored unencrypted** until the phase that adds encryption.
