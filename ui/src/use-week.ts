import type { SummaryResponse } from "@timefold/contracts";
import { useCallback, useMemo } from "react";
import type { ApiClient } from "./create-api-client";
import { addDays } from "./local-time";
import { useLoaded, type Loading } from "./use-snapshot";
import { weekBoundaries, weekDays, weekRows, type WeekRow } from "./week-grid";

export interface WeekData {
  /** Monday first. */
  rows: WeekRow[];
  /** The week's own totals, from the same definition of a session as the day. */
  summary: SummaryResponse;
}

/**
 * One week: its hourly rollups for the grid, and its summary for the totals.
 *
 * Two requests, not one. The rollups know how much time each hour holds, but
 * not how many sessions an app had, and a number nobody can stand behind is
 * worse than a second request. Core answers a past week from its rollup cache.
 */
export function useWeek(api: ApiClient, start: number, version: number): Loading<WeekData> {
  const days = useMemo(() => weekDays(start), [start]);
  const load = useCallback(async (): Promise<WeekData> => {
    // `to` is the week's end; core caps it at now, so this week is "so far".
    const [rollups, summary] = await Promise.all([
      api.fetchRollups(weekBoundaries(days)),
      api.fetchSummary({ from: start, to: addDays(start, 7) }),
    ]);
    return { rows: weekRows(days, rollups.intervals), summary };
  }, [api, days, start]);

  return useLoaded(String(start), version, load);
}
