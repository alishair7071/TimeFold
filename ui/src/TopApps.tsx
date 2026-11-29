import type { AppTotal } from "@timefold/contracts";
import { identifyApp, type AppTone } from "./app-identity";
import { AppTile } from "./components/AppTile";
import { formatDuration } from "./format-duration";

const SHOWN = 5;

const BAR: Record<AppTone, string> = {
  vscode: "bg-app-vscode",
  chrome: "bg-app-chrome",
  slack: "bg-app-slack",
  word: "bg-app-word",
  other: "bg-app-other",
};

/**
 * The apps with the most active time, largest first. Each bar is that app's
 * share of all active time in the range, so the bars of every app (shown or
 * not) would add up to one full track.
 */
export function TopApps({ apps, activeMs }: { apps: AppTotal[]; activeMs: number }) {
  if (apps.length === 0) {
    return <p className="py-6 text-body text-ink-muted">Nothing recorded yet today.</p>;
  }
  return (
    <ol className="flex flex-col gap-5">
      {apps.slice(0, SHOWN).map((total) => {
        const app = identifyApp(total.app);
        const share = activeMs > 0 ? total.activeMs / activeMs : 0;
        return (
          <li key={total.app ?? "unknown"} className="flex items-center gap-4">
            <AppTile initials={app.initials} tone={app.tone} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <p className="truncate text-card-title font-semibold">{app.name}</p>
                <p className="shrink-0 text-[15px] text-ink-secondary tabular-nums">
                  {formatDuration(total.activeMs)}
                </p>
              </div>
              <div
                className="mt-2 h-1.5 rounded-full bg-page"
                role="meter"
                aria-label={`${app.name} share of active time`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(share * 100)}
              >
                {/* React applies `style` through the DOM (element.style), which the
                    shell's CSP allows; only inline style attributes in HTML are blocked. */}
                <div
                  className={`h-full rounded-full ${BAR[app.tone]}`}
                  style={{ width: `${String(share * 100)}%` }}
                />
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
