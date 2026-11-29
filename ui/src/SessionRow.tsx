import type { Session } from "@timefold/contracts";
import { identifyApp } from "./app-identity";
import { AppTile } from "./components/AppTile";
import { Pill } from "./components/Pill";
import { formatDuration } from "./format-duration";
import { formatClock } from "./local-time";

/** One session, as in the Timeline design: time range, app, window title, duration. */
export function SessionRow({ session }: { session: Session }) {
  const app = identifyApp(session.app);
  return (
    <li className="flex items-center gap-5 rounded-control px-3 py-3 hover:bg-page">
      <span className="w-[116px] shrink-0 text-[15px] whitespace-nowrap text-ink-secondary tabular-nums">
        {formatClock(session.start)} – {formatClock(session.end)}
      </span>
      <AppTile initials={app.initials} tone={app.tone} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-card-title font-semibold">{app.name}</p>
        <p className="truncate text-body text-ink-secondary" title={session.title}>
          {session.title === "" ? "Untitled window" : session.title}
        </p>
      </div>
      <Pill tone={app.tone}>{formatDuration(session.durationMs)}</Pill>
    </li>
  );
}
