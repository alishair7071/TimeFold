import type { StoredEvent } from "@timefold/contracts";
import {
  CirclePause,
  CirclePlay,
  Coffee,
  Eraser,
  Lock,
  LockOpen,
  Moon,
  MousePointerClick,
  Play,
  Square,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { EXCLUDED_APP, identifyApp } from "./app-identity";
import { AppTile } from "./components/AppTile";
import { formatDay, formatTime, localDayKey } from "./local-time";

/**
 * Every stored event, newest first, raw: the debug view. It shows exactly what
 * the duration query works from, so you can watch idle, lock and restart
 * events arrive while testing.
 */
export function EventLog({ events, nowMs }: { events: StoredEvent[]; nowMs: number }) {
  if (events.length === 0) {
    return (
      <p className="px-2 py-10 text-center text-body text-ink-muted">
        No events yet. Click into another window and it shows up here.
      </p>
    );
  }

  return (
    <ol>
      {events.map((event, index) => {
        const previous = events[index - 1];
        const newDay = previous === undefined || localDayKey(previous.ts) !== localDayKey(event.ts);
        return (
          <Fragment key={event.id}>
            {newDay && (
              <li
                className={`px-2 pb-2 text-meta font-semibold tracking-[0.04em] text-ink-muted uppercase ${index === 0 ? "" : "pt-5"}`}
              >
                {formatDay(event.ts, nowMs)}
              </li>
            )}
            <EventRow event={event} />
          </Fragment>
        );
      })}
    </ol>
  );
}

function EventRow({ event }: { event: StoredEvent }) {
  const time = (
    <time
      dateTime={new Date(event.ts).toISOString()}
      className="w-[72px] shrink-0 text-[15px] whitespace-nowrap text-ink-secondary tabular-nums"
    >
      {formatTime(event.ts)}
    </time>
  );

  switch (event.type) {
    case "focus": {
      // An app you excluded. The row is kept, naming nothing, because it still
      // ends the session before it; no session, lane or total comes of it.
      const app = event.excluded ? EXCLUDED_APP : identifyApp(event);
      const title = event.excluded ? "An app you excluded was in front" : event.title;
      return (
        <li className="flex items-center gap-5 rounded-control px-2 py-3 hover:bg-page">
          {time}
          <AppTile app={event} />
          <div className="min-w-0">
            <p
              className="truncate text-card-title font-semibold"
              title={event.exe_path ?? event.app ?? undefined}
            >
              {app.name}
            </p>
            <p className="truncate text-body text-ink-secondary" title={title ?? undefined}>
              {title === null || title === "" ? "Untitled window" : title}
            </p>
          </div>
        </li>
      );
    }
    case "title_change":
      return (
        <li className="flex items-center gap-5 rounded-control px-2 py-1.5 hover:bg-page">
          {time}
          {/* Indented under the focus row it belongs to: same window, new title. */}
          <span className="w-10 shrink-0" aria-hidden />
          <p className="min-w-0 truncate text-body text-ink-secondary" title={event.title}>
            <span className="text-meta font-semibold text-ink-muted">Title → </span>
            {event.title === "" ? "Untitled window" : event.title}
          </p>
        </li>
      );
    case "idle_start":
      return <MarkerRow time={time} icon={Coffee} label="Away: no keyboard or mouse input" />;
    case "idle_end":
      return <MarkerRow time={time} icon={MousePointerClick} label="Back: input resumed" />;
    case "session_lock":
      return <MarkerRow time={time} icon={Lock} label="Locked" />;
    case "session_unlock":
      return <MarkerRow time={time} icon={LockOpen} label="Unlocked" />;
    case "system_suspend":
      return <MarkerRow time={time} icon={Moon} label="Went to sleep" />;
    case "system_resume":
      return <MarkerRow time={time} icon={Sun} label="Woke up" />;
    case "capture_paused":
      return <MarkerRow time={time} icon={CirclePause} label="Recording paused by you" />;
    case "capture_resumed":
      return <MarkerRow time={time} icon={CirclePlay} label="Recording resumed" />;
    case "history_gap_start":
      return <MarkerRow time={time} icon={Eraser} label="Deleted from here" />;
    case "history_gap_end":
      return <MarkerRow time={time} icon={Eraser} label="Deleted up to here" />;
    case "capture_started":
      return (
        <MarkerRow time={time} icon={Play} label={`Capture started (pid ${String(event.pid)})`} />
      );
    case "capture_stopped":
      return (
        <MarkerRow
          time={time}
          icon={Square}
          label={
            event.pid === null
              ? "Capture stopped: the app ended without a clean stop (last sign of life)"
              : `Capture stopped (pid ${String(event.pid)})`
          }
        />
      );
  }
}

/** A quiet row for presence and lifecycle events: they end or resume sessions. */
function MarkerRow({
  time,
  icon: Icon,
  label,
}: {
  time: ReactNode;
  icon: LucideIcon;
  label: string;
}) {
  return (
    <li className="flex items-center gap-5 rounded-control px-2 py-1.5 hover:bg-page">
      {time}
      <span className="grid w-10 shrink-0 place-items-center text-ink-muted" aria-hidden>
        <Icon size={16} strokeWidth={2} />
      </span>
      <p className="text-body text-ink-muted">{label}</p>
    </li>
  );
}
