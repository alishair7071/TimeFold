import type { Settings, StorageUsage } from "@timefold/contracts";
import { formatBytes } from "./format-bytes";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The sidebar's storage line: how much of the limit, and how far back. */
export function StorageMeter({
  storage,
  settings,
  now,
}: {
  storage: StorageUsage;
  settings: Settings;
  now: number;
}) {
  const { databaseBytes, limitBytes, oldestAt } = storage;
  const share = Math.min(1, databaseBytes / limitBytes);
  const limitDays = settings.activityRetentionDays;
  // A day that has begun is kept, and the pruner never keeps more than the limit.
  const days =
    oldestAt === null ? 0 : Math.min(limitDays, Math.max(1, Math.ceil((now - oldestAt) / DAY_MS)));
  return (
    <div className="mt-5 px-2">
      <div className="flex items-baseline justify-between gap-2 text-body">
        <span className="text-ink-secondary">Storage</span>
        <span className="font-bold whitespace-nowrap">
          {formatBytes(databaseBytes)} of {formatBytes(limitBytes)}
        </span>
      </div>
      <div
        role="meter"
        aria-label="Storage used"
        aria-valuemin={0}
        aria-valuemax={limitBytes}
        aria-valuenow={Math.min(databaseBytes, limitBytes)}
        aria-valuetext={`${formatBytes(databaseBytes)} of ${formatBytes(limitBytes)}`}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-border"
      >
        <div
          className="h-full min-w-0.5 rounded-full bg-accent"
          style={{ width: `${String(share * 100)}%` }}
        />
      </div>
      <p className="mt-2 text-meta text-ink-muted">
        {days} of {limitDays} days kept
      </p>
    </div>
  );
}
