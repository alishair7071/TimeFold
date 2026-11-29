import type { HotkeyStatus, SessionsResponse, SummaryResponse } from "@timefold/contracts";
import { AppWindow, Clock, Target } from "lucide-react";
import { useMemo } from "react";
import { identifyApp } from "./app-identity";
import { Card } from "./components/Card";
import { StatCard } from "./components/StatCard";
import type { ApiClient } from "./create-api-client";
import { formatDuration, formatDurationDelta } from "./format-duration";
import { addDays, formatClock, formatDate, greeting, sameTimeYesterday, today } from "./local-time";
import { HourChart } from "./HourChart";
import { hourBars, hoursSoFar, type HourBar } from "./hour-bars";
import { SessionRow } from "./SessionRow";
import { TopApps } from "./TopApps";
import { usePolling } from "./use-polling";

/** Durations move slowly; every 10 s is plenty and keeps the queries rare. */
const REFRESH_MS = 10_000;
const RECENT_SESSIONS = 8;

interface HomeData {
  now: number;
  today: SummaryResponse;
  yesterday: SummaryResponse;
  sessions: SessionsResponse;
  bars: HourBar[];
}

/**
 * Today at a glance, from real durations only. The design's other cards
 * (Moments saved, Recent moments, search) need later phases
 * and are left out rather than shown with placeholder numbers.
 */
export function HomePage({ api, hotkey }: { api: ApiClient; hotkey: HotkeyStatus | undefined }) {
  const state = usePolling(
    useMemo(
      () => async (): Promise<HomeData> => {
        // The clock is read here, at fetch time, not during render.
        const now = Date.now();
        const range = today(now);
        const day = { from: range.from, to: addDays(now, 1) };
        const [todaySummary, yesterday, sessions, hours] = await Promise.all([
          api.fetchSummary(range),
          api.fetchSummary(sameTimeYesterday(now)),
          api.fetchSessions(range, { limit: RECENT_SESSIONS }),
          // Ends at the same `now` as the summary, so the hours add up to it.
          api.fetchRollups(hoursSoFar(day, now)),
        ]);
        return {
          now,
          today: todaySummary,
          yesterday,
          sessions,
          bars: hourBars(day, hours.intervals),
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
        {hotkey?.registered === true && <HotkeyHint label={hotkey.label} />}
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
        <HomeContent data={data} />
      )}
    </>
  );
}

function HomeContent({ data }: { data: HomeData }) {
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
              : `${identifyApp(longest.app).name}, ${formatClock(longest.start)} – ${formatClock(longest.end)}`
          }
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_400px] items-stretch gap-4">
        <HourChart bars={data.bars} />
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
              <li key={session.id} className="rounded-control hover:bg-page">
                <SessionRow session={session} />
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}

/** The global shortcut, as key caps. Shown only when it actually works. */
function HotkeyHint({ label }: { label: string }) {
  return (
    <p className="flex items-center gap-2 pt-2 text-meta text-ink-muted">
      Open the Timeline from anywhere
      {label.split(" ").map((key) => (
        <kbd
          key={key}
          className="rounded-[6px] border border-border bg-surface px-2 py-0.5 font-sans font-semibold text-ink-secondary shadow-card"
        >
          {key}
        </kbd>
      ))}
    </p>
  );
}
