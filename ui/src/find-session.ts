import type { Session } from "@timefold/contracts";
import type { ApiClient } from "./create-api-client";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Look close by first: the neighbour is nearly always within a day. */
const SEARCH_DAYS = [1, 7, 31] as const;
export const MAX_SEARCH_DAYS = 31;

export interface SessionKey {
  startedAt: number;
  id: number;
}

/**
 * The nearest session outside the loaded day, before or after `origin`, or null
 * if there is none within 31 days. `edge` is the day's start or end.
 */
export async function findSession(
  api: ApiClient,
  direction: "before" | "after",
  origin: SessionKey,
  edge: number,
): Promise<Session | null> {
  const cursor = `${String(origin.startedAt)}:${String(origin.id)}`;
  for (const days of SEARCH_DAYS) {
    const span = days * DAY_MS;
    const range =
      direction === "before"
        ? { from: Math.max(0, edge - span), to: edge }
        : { from: edge, to: edge + span };
    const { sessions } = await api.fetchSessions(range, { limit: 1, [direction]: cursor });
    const found = sessions[0];
    if (found !== undefined) return found;
  }
  return null;
}
