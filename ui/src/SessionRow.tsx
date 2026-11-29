import type { Session } from "@timefold/contracts";
import { identifyApp } from "./app-identity";
import { AppTile } from "./components/AppTile";
import { Pill } from "./components/Pill";
import { formatDuration } from "./format-duration";
import { formatClock } from "./local-time";

/** One session, as in the Timeline design: time range, app, window title, duration. */
export function SessionRow({
  session,
  selected = false,
}: {
  session: Session;
  selected?: boolean;
}) {
  const app = identifyApp(session.app);
  return (
    <span className="flex items-center gap-5 rounded-control px-3 py-3">
      <span
        className={`w-[116px] shrink-0 text-[15px] whitespace-nowrap tabular-nums ${selected ? "text-accent-ink" : "text-ink-secondary"}`}
      >
        {formatClock(session.start)} – {formatClock(session.end)}
      </span>
      <AppTile app={session.app} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-card-title font-semibold">{app.name}</span>
        <span className="block truncate text-body text-ink-secondary" title={session.title}>
          {session.title === "" ? "Untitled window" : session.title}
        </span>
      </span>
      <Pill tone={app.tone}>{formatDuration(session.durationMs)}</Pill>
    </span>
  );
}
