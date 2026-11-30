import type { StorageUsage } from "@timefold/contracts";
import { formatBytes } from "../format-bytes";

/** How much of the limit is used, and by what. */
export function StorageBar({ storage }: { storage: StorageUsage }) {
  const { databaseBytes, limitBytes, breakdown, cleaning } = storage;
  const free = limitBytes - databaseBytes;
  const parts =
    breakdown === null
      ? [{ name: "Used", bytes: databaseBytes, color: "bg-accent" }]
      : [
          { name: "Screen text", bytes: breakdown.textBytes, color: "bg-accent" },
          { name: "Activity log", bytes: breakdown.activityBytes, color: "bg-app-word" },
        ];
  return (
    <div className="rounded-control bg-page px-5 py-4">
      <div className="flex items-baseline justify-between gap-4 text-body">
        <span className="font-bold">{formatBytes(databaseBytes)} used</span>
        <span className="text-ink-muted">
          {cleaning
            ? "Cleaning up…"
            : free >= 0
              ? `${formatBytes(free)} free`
              : `${formatBytes(-free)} over the limit`}
        </span>
      </div>
      {/* Widths are shares of the limit; a sliver stays visible at 2 px. */}
      <div className="mt-2.5 flex h-2 gap-0.5 overflow-hidden rounded-full bg-border" aria-hidden>
        {parts.map(({ name, bytes, color }) => (
          <span
            key={name}
            className={`min-w-0.5 ${color}`}
            style={{ width: `${String(Math.min(100, (bytes / limitBytes) * 100))}%` }}
          />
        ))}
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-meta text-ink-secondary">
        {breakdown === null ? (
          <li>Measuring what it is used for…</li>
        ) : (
          parts.map(({ name, bytes, color }) => (
            <li key={name} className="flex items-center gap-2">
              <span aria-hidden className={`size-2 rounded-[3px] ${color}`} />
              {name} {formatBytes(bytes)}
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
