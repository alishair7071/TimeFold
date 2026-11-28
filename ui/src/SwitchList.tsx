import type { StoredEvent } from "@timefold/contracts";
import { Fragment } from "react";
import { identifyApp } from "./app-identity";
import { AppTile } from "./components/AppTile";
import { formatDay, formatTime, localDayKey } from "./format-timestamp";

/**
 * Focus events newest first, with a heading wherever the local day changes.
 *
 * No durations: "until the next switch" would be wrong across a lock screen,
 * sleep, or a stretch when TimeFold wasn't running. Durations need session
 * boundaries, which come in a later phase.
 */
export function SwitchList({ events, nowMs }: { events: StoredEvent[]; nowMs: number }) {
  if (events.length === 0) {
    return (
      <p className="px-2 py-10 text-center text-body text-ink-muted">
        No switches yet. Click into another window and it shows up here.
      </p>
    );
  }

  return (
    <ol>
      {events.map((event, index) => {
        const previous = events[index - 1];
        const newDay = previous === undefined || localDayKey(previous.ts) !== localDayKey(event.ts);
        const app = identifyApp(event.app);
        return (
          <Fragment key={event.id}>
            {newDay && (
              <li
                className={`px-2 pb-2 text-meta font-semibold tracking-[0.04em] text-ink-muted uppercase ${index === 0 ? "" : "pt-5"}`}
              >
                {formatDay(event.ts, nowMs)}
              </li>
            )}
            <li className="flex items-center gap-5 rounded-control px-2 py-3 hover:bg-page">
              <time
                dateTime={new Date(event.ts).toISOString()}
                className="w-[72px] shrink-0 text-[15px] whitespace-nowrap text-ink-secondary tabular-nums"
              >
                {formatTime(event.ts)}
              </time>
              <AppTile initials={app.initials} tone={app.tone} />
              <div className="min-w-0">
                <p
                  className="truncate text-card-title font-semibold"
                  title={event.app ?? undefined}
                >
                  {app.name}
                </p>
                <p className="truncate text-body text-ink-secondary" title={event.title}>
                  {event.title === "" ? "Untitled window" : event.title}
                </p>
              </div>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}
