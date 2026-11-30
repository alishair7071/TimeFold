import { appKey, ROLLUP_TOP_APPS, type AppRef, type RollupsResponse } from "@timefold/contracts";
import { MIN_SESSION_MS, type EventStore, type IntervalTotals } from "@timefold/storage";

/** A 60-day picker plus a few months of hour charts. Each entry is about 1 KB. */
const MAX_CACHED_INTERVALS = 4_000;

/**
 * Rollups, with a cache for intervals that are over.
 *
 * CACHE RULES
 * - An interval is cached once its end is in the past, by at least the shortest
 *   session: one that began just before the end may still become long enough
 *   to count. No timezone needed: core doesn't know where "today" starts.
 * - "Over" doesn't mean nothing can change: some events are stored late and
 *   dated earlier. idle_start is dated at your last input, and after a sleep
 *   that can be yesterday. So every stored batch calls invalidateFrom() with its
 *   earliest timestamp, and intervals ending after it are forgotten. Events can
 *   only affect time after themselves, so nothing else needs to go.
 * - The key is the interval's two boundaries. All apps are kept per interval;
 *   the top apps are chosen afterwards, because they depend on the whole request.
 *
 * Deleting history calls clear(), or the day picker would keep showing days
 * whose data is gone.
 */
export class RollupService {
  readonly #store: Pick<EventStore, "rollup">;
  readonly #cache = new Map<string, IntervalTotals>();

  constructor(store: Pick<EventStore, "rollup">) {
    this.#store = store;
  }

  rollup(boundaries: readonly number[], now: number): RollupsResponse {
    const intervals = this.#intervals(boundaries, now);

    const totals = new Map<string, { ref: AppRef; activeMs: number }>();
    for (const { apps } of intervals) {
      for (const { app, excluded, activeMs } of apps) {
        const ref = { app, excluded };
        const total = totals.get(appKey(ref));
        if (total === undefined) totals.set(appKey(ref), { ref, activeMs });
        else total.activeMs += activeMs;
      }
    }
    const top = [...totals]
      .sort(([a, { activeMs: aMs }], [b, { activeMs: bMs }]) => bMs - aMs || a.localeCompare(b))
      .slice(0, ROLLUP_TOP_APPS);
    const topKeys = new Set(top.map(([key]) => key));

    return {
      topApps: top.map(([, { ref }]) => ref),
      intervals: intervals.map(({ from, to, sessionCount, apps }) => {
        const activeMs = sum(apps);
        const named = apps.filter((app) => topKeys.has(appKey(app)));
        return { from, to, activeMs, sessionCount, apps: named, otherMs: activeMs - sum(named) };
      }),
    };
  }

  /** Events dated `ts` or later were just stored. */
  invalidateFrom(ts: number): void {
    for (const [key, interval] of this.#cache) {
      if (interval.to > ts) this.#cache.delete(key);
    }
  }

  clear(): void {
    this.#cache.clear();
  }

  #intervals(boundaries: readonly number[], now: number): IntervalTotals[] {
    const result: IntervalTotals[] = [];
    let i = 0;
    while (i + 1 < boundaries.length) {
      const hit = this.#cached(boundaries[i], boundaries[i + 1]);
      if (hit !== undefined) {
        result.push(hit);
        i += 1;
        continue;
      }
      // Compute neighbouring misses in one query.
      let end = i + 1;
      while (
        end + 1 < boundaries.length &&
        this.#cached(boundaries[end], boundaries[end + 1]) === undefined
      ) {
        end += 1;
      }
      result.push(...this.#compute(boundaries.slice(i, end + 1), now));
      i = end;
    }
    return result;
  }

  #compute(boundaries: readonly number[], now: number): IntervalTotals[] {
    // An open session runs to the last boundary, so none may be in the future:
    // it would count time that hasn't happened yet.
    const capped = boundaries.map((boundary) => Math.min(boundary, now));
    return this.#store.rollup(capped, now).map((interval, i) => {
      const from = boundaries[i] ?? interval.from;
      const to = boundaries[i + 1] ?? interval.to;
      const totals = { ...interval, from, to };
      if (to <= now - MIN_SESSION_MS) this.#remember(totals);
      return totals;
    });
  }

  #cached(from: number | undefined, to: number | undefined): IntervalTotals | undefined {
    return this.#cache.get(key(from, to));
  }

  #remember(interval: IntervalTotals): void {
    this.#cache.set(key(interval.from, interval.to), interval);
    if (this.#cache.size > MAX_CACHED_INTERVALS) {
      // A Map iterates in insertion order, so the first key is the oldest.
      const oldest = this.#cache.keys().next();
      if (oldest.done !== true) this.#cache.delete(oldest.value);
    }
  }
}

function key(from: number | undefined, to: number | undefined): string {
  return `${String(from)}:${String(to)}`;
}

function sum(apps: readonly { activeMs: number }[]): number {
  return apps.reduce((total, { activeMs }) => total + activeMs, 0);
}
