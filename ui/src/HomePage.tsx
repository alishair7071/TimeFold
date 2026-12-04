import type { HotkeyStatus, SessionsResponse, SummaryResponse } from "@timefold/contracts";
import { AppWindow, Clock, Target } from "lucide-react";
import { useMemo } from "react";
import { identifyApp } from "./app-identity";
import { Card } from "./components/Card";
import { StatCard } from "./components/StatCard";
import type { ApiClient } from "./create-api-client";
import { formatDuration, formatDurationDelta } from "./format-duration";
import { addDays, formatClock, formatDate, greeting, sameTimeYesterday, today } from "./local-time";
import { HomeSearchBox } from "./HomeSearchBox";
import { HourChart } from "./HourChart";
import { barsBetween, hourBars, hoursSoFar, recentDays, type HourBar } from "./hour-bars";
import { SessionRow } from "./SessionRow";
import { TopApps } from "./TopApps";
import { usePolling } from "./use-polling";

/** Durations move slowly; every 10 s is plenty and keeps the queries rare. */
const REFRESH_MS = 10_000;
const RECENT_SESSIONS = 8;
const RECENT_DAYS = 7;

interface HomeData {
  now: number;
  today: SummaryResponse;
  yesterday: SummaryResponse;
  sessions: SessionsResponse;
  /** One bar per hour of today, and one per day of the last seven. */
  bars: HourBar[];
  dayBars: HourBar[];
}

/**
 * Today at a glance, from real durations only. The design's other cards
 * (Moments saved, Recent moments) need later phases
 * and are left out rather than shown with placeholder numbers.
 */
export function HomePage({
  api,
  hotkey,
  onSearch,
  onOpenSession,
}: {
  api: ApiClient;
  hotkey: HotkeyStatus | undefined;
  onSearch: (query: string) => void;
  /** Opens one session's own page. */
  onOpenSession: (id: number) => void;
}) {
  const state = usePolling(
    useMemo(
      () => async (): Promise<HomeData> => {
        // The clock is read here, at fetch time, not during render.
        const now = Date.now();
        const range = today(now);
        const day = { from: range.from, to: addDays(now, 1) };
        const week = recentDays(now, RECENT_DAYS);
        const [todaySummary, yesterday, sessions, hours, days] = await Promise.all([
          api.fetchSummary(range),
          api.fetchSummary(sameTimeYesterday(now)),
          api.fetchSessions(range, { limit: RECENT_SESSIONS }),
          // Ends at the same `now` as the summary, so the hours add up to it.
          api.fetchRollups(hoursSoFar(day, now)),
          // Eight boundaries; core answers the days that have passed from its cache.
          api.fetchRollups(week),
        ]);
        return {
          now,
          today: todaySummary,
          yesterday,
          sessions,
          bars: hourBars(day, hours.intervals),
          dayBars: barsBetween(week, days.intervals),
        };
      },
      [api],
    ),
    REFRESH_MS,
  );

  const data =
    state.status === "ok"
      ? state.data
      : state.status === "error"
        ? (state.lastData ?? undefined)
        : undefined;

  return (
    <>
      <header className="mb-7 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-title">{data === undefined ? "Home" : greeting(data.now)}</h1>
          {data !== undefined && (
            <p className="mt-1.5 text-[15px] text-ink-secondary">
              {formatDate(data.now)} · active for {formatDuration(data.today.activeMs)} today
            </p>
          )}
        </div>
        <HomeSearchBox hotkey={hotkey} onSearch={onSearch} />
      </header>

      {state.status === "error" && (
        <p
          role="alert"
          className="mb-4 rounded-control border border-danger-border bg-danger-soft px-4 py-3 text-body text-danger-ink"
        >
          Could not load today's activity: {state.error.message}
        </p>
      )}

      {data === undefined ? (
        <p className="py-10 text-body text-ink-muted">Loading…</p>
      ) : (
        <HomeContent data={data} onOpenSession={onOpenSession} />
      )}
    </>
  );
}

function HomeContent({
  data,
  onOpenSession,
}: {
  data: HomeData;
  onOpenSession: (id: number) => void;
}) {
  const { today: summary, yesterday, sessions } = data;
  const longest = summary.longestSession;
  const delta = summary.activeMs - yesterday.activeMs;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-4">
        <StatCard
          label="Active time"
          value={formatDuration(summary.activeMs)}
          icon={Clock}
          tone="accent"
          detail={
            yesterday.activeMs === 0 ? (
              // "+2h 14m vs yesterday" would be true but meaningless on day one.
              "Nothing recorded yesterday by this time"
            ) : (
              <span className={delta > 0 ? "font-medium text-success-ink" : undefined}>
                {formatDurationDelta(delta)} vs yesterday
              </span>
            )
          }
        />
        <StatCard
          label="Apps used"
          value={String(summary.appCount)}
          icon={AppWindow}
          tone="slack"
          detail={`across ${String(summary.switchCount)} window ${summary.switchCount === 1 ? "switch" : "switches"}`}
        />
        <StatCard
          label="Longest focus"
          value={longest === null ? "—" : formatDuration(longest.durationMs)}
          icon={Target}
          tone="vscode"
          detail={
            longest === null
              ? "Nothing recorded yet today"
              : `${identifyApp(longest).name}, ${formatClock(longest.start)} – ${formatClock(longest.end)}`
          }
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_400px] items-stretch gap-4">
        <HourChart hours={data.bars} days={data.dayBars} />
        <Card className="px-7 py-6">
          <h2 className="mb-5 text-card-title">Top apps today</h2>
          <TopApps apps={summary.apps} activeMs={summary.activeMs} />
        </Card>
      </div>

      <Card className="px-6 pt-6 pb-4">
        <h2 className="mb-3 px-3 text-card-title">Recent sessions</h2>
        {sessions.sessions.length === 0 ? (
          <p className="px-3 py-6 text-body text-ink-muted">
            No sessions yet today. They appear as you work.
          </p>
        ) : (
          <ol>
            {sessions.sessions.map((session) => (
              <li key={session.id}>
                <button
                  type="button"
                  onClick={() => onOpenSession(session.id)}
                  className="block w-full cursor-pointer rounded-control text-left hover:bg-page focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                >
                  <SessionRow session={session} />
                </button>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
