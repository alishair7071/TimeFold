import type { Session } from "@timefold/contracts";
import { identifyApp } from "./app-identity";
import { AppTile } from "./components/AppTile";
import { Card } from "./components/Card";
import type { ApiClient } from "./create-api-client";
import { formatDuration } from "./format-duration";
import { formatClock, formatDate, formatTime, localDayKey } from "./local-time";
import { windowTitle } from "./SessionRow";
import { SessionText } from "./SessionText";

interface SessionDetailProps {
  api: ApiClient;
  session: Session | null;
  /** The selected moment. */
  ts: number;
  /** When the day's data was read: where a session still going on has got to. */
  asOf: number;
}

export function SessionDetail({ api, session, ts, asOf }: SessionDetailProps) {
  return (
    <Card className="px-7 py-7">
      {session === null ? (
        <div>
          <h2 className="text-card-title">Nothing recorded at this moment</h2>
          <p className="mt-1 text-body text-ink-secondary">
            {formatDate(ts)}, {formatTime(ts)}
          </p>
        </div>
      ) : (
        <>
          <SessionFacts session={session} ts={ts} asOf={asOf} />
          {!session.excluded && <SessionText api={api} session={session} asOf={asOf} />}
        </>
      )}
    </Card>
  );
}

function SessionFacts({ session, ts, asOf }: { session: Session; ts: number; asOf: number }) {
  const app = identifyApp(session);
  const end = session.endedAt ?? Math.max(asOf, session.end);
  const facts = [
    { label: "Selected moment", value: `${formatDate(ts)}, ${formatTime(ts)}` },
    {
      label: "Session",
      value: `${withDay(session.startedAt, ts)} – ${session.endedAt === null ? "now" : withDay(end, ts)}`,
    },
    {
      label: "Duration",
      value: `${formatDuration(end - session.startedAt)}${session.endedAt === null ? " so far" : ""}`,
    },
  ];
  return (
    <div>
      <div className="flex items-center gap-4">
        <AppTile app={session} />
        <div className="min-w-0">
          <h2 className="truncate text-card-title">{app.name}</h2>
          {/* Titles can change during a session; this is the one it began with. */}
          <p
            className="line-clamp-2 text-body break-words text-ink-secondary"
            title={windowTitle(session)}
          >
            {windowTitle(session)}
          </p>
        </div>
      </div>
      <dl className="mt-5 flex flex-col gap-2.5">
        {facts.map(({ label, value }) => (
          <div key={label} className="flex items-baseline justify-between gap-4 text-body">
            <dt className="shrink-0 text-ink-muted">{label}</dt>
            <dd className="text-right font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {!session.excluded && (
        <p className="mt-4 text-meta text-ink-muted">
          The title shown is the one the window had when the session began.
        </p>
      )}
    </div>
  );
}

/** The time, with its date when it falls on another day than the selected moment. */
function withDay(epochMs: number, ts: number): string {
  return localDayKey(epochMs) === localDayKey(ts)
    ? formatClock(epochMs)
    : `${formatDate(epochMs)} ${formatClock(epochMs)}`;
}
