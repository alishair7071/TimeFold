import { useState } from "react";
import { Card } from "./components/Card";
import { SegmentedControl } from "./components/SegmentedControl";
import { formatDuration } from "./format-duration";
import { busiestStretch, type HourBar } from "./hour-bars";
import { formatClock, formatDay, formatWeekday } from "./local-time";

const RANGES = [
  { value: "today", label: "Today" },
  { value: "week", label: "Week" },
] as const;
type Range = (typeof RANGES)[number]["value"];

const STRETCH_HOURS = 3;
const LABEL_EVERY = 3;

/**
 * Active time per local hour of today, or per day over the last seven days.
 * Bar height is the share of the tallest bar. By hour, the busiest
 * three-hour stretch is accented; by day, the busiest day is.
 */
export function HourChart({ hours, days }: { hours: HourBar[]; days: HourBar[] }) {
  const [range, setRange] = useState<Range>("today");
  const byHour = range === "today";
  const bars = byHour ? hours : days;
  const max = Math.max(...bars.map(({ activeMs }) => activeMs));
  const stretch = byHour ? busiestStretch(bars, STRETCH_HOURS) : null;
  // The last bar is today so far, so "today" is a fair winner among the days.
  const busiest = bars.reduce<HourBar | null>(
    (most, bar) => (most === null || bar.activeMs > most.activeMs ? bar : most),
    null,
  );
  // The last bar ends at the moment the data was read: that is "now" for naming days.
  const nowMs = bars.at(-1)?.to ?? 0;

  return (
    <Card className="px-7 py-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-card-title">{byHour ? "Activity by hour" : "Activity by day"}</h2>
          <p className="mt-0.5 text-body text-ink-secondary">
            {byHour
              ? stretch === null
                ? "Nothing recorded yet today"
                : `Busiest stretch was ${formatClock(stretch.from)} – ${formatClock(stretch.to)}`
              : busiest === null || busiest.activeMs === 0
                ? "Nothing recorded in the last seven days"
                : `Busiest day was ${formatDay(busiest.from, nowMs)}, ${formatDuration(busiest.activeMs)}`}
          </p>
        </div>
        <SegmentedControl label="Range" options={RANGES} value={range} onChange={setRange} />
      </div>

      {/* A list, so each hour is read out and reachable with Tab for its tooltip. */}
      <ol
        className="mt-6 flex h-[236px] items-end gap-1.5 border-b border-border"
        aria-label="Active time per hour"
      >
        {bars.map(({ from, to, activeMs }) => {
          const share = max === 0 ? 0 : activeMs / max;
          const accented = byHour
            ? stretch !== null && from >= stretch.from && to <= stretch.to
            : activeMs > 0 && activeMs === max;
          const when = byHour
            ? `${formatClock(from)} – ${formatClock(to)}`
            : formatDay(from, nowMs);
          const label = `${when}: ${activeMs === 0 ? "no activity" : formatDuration(activeMs)}`;
          return (
            <li
              key={from}
              tabIndex={0}
              aria-label={label}
              className="group relative flex h-full flex-1 items-end rounded-[4px] focus-visible:outline-2 focus-visible:outline-accent"
            >
              {activeMs > 0 && (
                <span
                  className={`block min-h-[2px] w-full rounded-t-[4px] group-hover:brightness-95 ${
                    accented ? "bg-accent" : share < 1 / 3 ? "bg-accent-light" : "bg-accent-mid"
                  }`}
                  style={{ height: `${String(share * 100)}%` }}
                />
              )}
              <span
                aria-hidden
                className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-[8px] bg-ink px-2.5 py-1.5 text-meta whitespace-nowrap text-white group-hover:block group-focus-visible:block"
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="mt-2 flex gap-1.5" aria-hidden>
        {bars.map(({ from }, index) => (
          <span key={from} className="relative h-5 flex-1">
            {byHour ? (
              index % LABEL_EVERY === 0 && (
                <span className="absolute left-0 text-meta whitespace-nowrap text-ink-muted tabular-nums">
                  {formatClock(from)}
                </span>
              )
            ) : (
              <span className="block text-center text-meta whitespace-nowrap text-ink-muted">
                {formatWeekday(from)}
              </span>
            )}
          </span>
        ))}
      </div>
    </Card>
  );
}
