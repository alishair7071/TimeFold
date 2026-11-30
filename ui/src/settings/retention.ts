import type { Settings } from "@timefold/contracts";

export type Retention = Pick<
  Settings,
  "textRetentionDays" | "activityRetentionDays" | "storageLimitGb"
>;

export const TEXT_DAYS = [1, 7, 14, 30, 60, 90, 180, 365] as const;
export const ACTIVITY_DAYS = [30, 60, 90, 180, 365, 730, 1_095] as const;
export const LIMIT_GB = [1, 2, 5, 10, 20, 50, 100] as const;

/** Text can't outlive the activity it belongs to, so the other one follows. */
export function withTextDays(current: Retention, textRetentionDays: number): Retention {
  const activityRetentionDays = Math.max(current.activityRetentionDays, textRetentionDays);
  return { ...current, textRetentionDays, activityRetentionDays };
}

export function withActivityDays(current: Retention, activityRetentionDays: number): Retention {
  const textRetentionDays = Math.min(current.textRetentionDays, activityRetentionDays);
  return { ...current, textRetentionDays, activityRetentionDays };
}

/** Whether `next` deletes something `current` would keep. */
export function deletesMore(next: Retention, current: Retention, usedBytes: number): boolean {
  return (
    next.textRetentionDays < current.textRetentionDays ||
    next.activityRetentionDays < current.activityRetentionDays ||
    (next.storageLimitGb < current.storageLimitGb &&
      usedBytes > next.storageLimitGb * 1_000_000_000)
  );
}

/** "1 day", "2 weeks", "1 month", "2 years"; anything uneven in days. */
export function formatDays(days: number): string {
  for (const [unit, length] of [
    ["year", 365],
    ["month", 30],
    ["week", 7],
  ] as const) {
    // 60 days reads as "60 days" in the design, and "2 months" would be 61 or 62.
    if (days === length || (unit !== "month" && days % length === 0)) {
      return plural(days / length, unit);
    }
  }
  return plural(days, "day");
}

function plural(count: number, unit: string): string {
  return `${String(count)} ${unit}${count === 1 ? "" : "s"}`;
}
