import type { CaptureEvent } from "@timefold/contracts";

/** [from, to), UTC epoch ms. */
interface Range {
  from: number;
  to: number;
}

/**
 * Decides which of capture's events are stored. Capture already follows the
 * same rules; this is for the moments around a change, when an event that was on
 * its way arrives after it, and so that a fault in capture can't break a promise
 * made to you.
 *
 * - While you pause recording: nothing.
 * - Inside a part of history you deleted: nothing that names a window.
 * - From an app you excluded: a focus naming nothing, which ends the session
 *   before it and starts none of its own, no more.
 * - With text reading off: no text.
 */
export class EventGate {
  #excluded: ReadonlySet<string> = new Set();
  #textReading = true;
  #pausedSince: number | null = null;
  #lastPause: Range | null = null;
  #turnedAway: Range | null = null;

  configure(excludedApps: readonly string[], textReading: boolean): void {
    this.#excluded = new Set(excludedApps.map((exe) => exe.toLowerCase()));
    this.#textReading = textReading;
  }

  pause(since: number): void {
    this.#pausedSince = since;
  }

  resume(now: number): void {
    if (this.#pausedSince !== null) this.#lastPause = { from: this.#pausedSince, to: now };
    this.#pausedSince = null;
  }

  /** History in this range is being deleted. Only the latest range is remembered. */
  turnAway(range: Range): void {
    this.#turnedAway = range;
  }

  /** The event to store, or null for none. */
  admit(event: CaptureEvent): CaptureEvent | null {
    if (this.#pausedSince !== null && event.ts >= this.#pausedSince) return null;
    if (isIn(this.#lastPause, event.ts)) return null;

    switch (event.type) {
      case "focus":
        if (isIn(this.#turnedAway, event.ts)) return null;
        return this.#isExcluded(event.app)
          ? { ...event, pid: null, app: null, exe_path: null, title: null, excluded: true }
          : event;
      case "title_change":
        return isIn(this.#turnedAway, event.ts) || this.#isExcluded(event.app) ? null : event;
      case "text_snapshot":
        return isIn(this.#turnedAway, event.ts) || this.#isExcluded(event.app) || !this.#textReading
          ? null
          : event;
      default:
        return event;
    }
  }

  #isExcluded(app: string | null): boolean {
    return app !== null && this.#excluded.has(app.toLowerCase());
  }
}

function isIn(range: Range | null, ts: number): boolean {
  return range !== null && ts >= range.from && ts < range.to;
}
