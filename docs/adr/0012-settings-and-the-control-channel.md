# 12. Settings, exclusions and pauses

**Status:** accepted (phase 5)

## Decisions

1. **One JSON document with a revision.** Strict: unknown fields are rejected. A save carries the revision it started from and gets 409 if the settings changed meanwhile, so the tray and the Settings page can't overwrite each other.
2. **Settings that can't be read stop recording.** The defaults exclude no apps, so falling back to them would quietly record what you asked not to.
3. **Core talks to capture over stdin**, in JSON Lines. The end of stdin still means "exit" ([ADR 5](0005-stdin-eof-as-shutdown-signal.md)). Capture records nothing before its first `config`.
4. **An excluded app is a focus event without a name, and no session.** The row is stored because it ends the session before it at the right time: drop it, and the app you were in beforehand is credited with the time you spent in the excluded one. `pid` is null too: it identifies a running app. Nothing else comes of the row — no session, no lane, no app total, no time counted — so an excluded app leaves a plain gap in the day. (Amended: until December 2026 it kept its time and appeared everywhere as "Private app". Hiding an app should hide it.)
5. **A Store app's focus is held until its real process is known** (up to 5 s). It first appears as ApplicationFrameHost with the app's name as title, which would give an excluded app away.
6. **The rules are applied twice**: by capture, so that nothing private reaches the pipe, and by core ([event-gate.ts](../../core/src/event-gate.ts)), for events that were already on their way.
7. **A pause you asked for survives restarts.** `capture_started` ends every other pause, but not that one. `capture_resumed` ends all pauses, and capture then restates whichever still apply.
8. **Control messages carry core's time**, and capture dates nothing it sends in answer earlier. Python's clock on Windows can be up to 16 ms behind.

## Limits

- **Hotkeys.** Windows refuses only what another program registered globally. Shortcuts an app uses in its own window can be taken from it, so the UI warns about common ones ([known-shortcuts.ts](../../ui/src/known-shortcuts.ts)). There is no way to ask an app.
- **An app Windows won't name** can't be matched against the exclusions.
- **Another app can show an excluded app's content**, such as a taskbar preview or a screen share.
