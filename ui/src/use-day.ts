import type { Session, UiBridge } from "@timefold/contracts";
import { useEffect, useState } from "react";
import type { ApiClient } from "./create-api-client";
import type { TimeRange } from "./local-time";
import { readStream } from "./read-stream";

/** The open session keeps growing even when no event arrives. */
const LIVE_REFRESH_MS = 10_000;
const MAX_SESSIONS = 20_000;

export interface DayData {
  /** Oldest first. */
  sessions: Session[];
  /** When this was asked for. The open session covers at least up to here. */
  requestedAt: number;
  /** True if the day has more sessions than one request returns. */
  truncated: boolean;
}

export interface DayState {
  /** Undefined until this day's data has arrived; never another day's. */
  data: DayData | undefined;
  error: Error | null;
  connected: boolean;
}

/**
 * One day's sessions, kept current: re-fetched whenever the stream says
 * something inside the day changed, and every 10 s while the day is today.
 */
export function useDay(
  api: ApiClient,
  bridge: UiBridge,
  { from, to }: TimeRange,
  isToday: boolean,
): DayState {
  const [loaded, setLoaded] = useState<{ from: number; data: DayData } | null>(null);
  const [failed, setFailed] = useState<{ from: number; error: Error } | null>(null);
  const [connected, setConnected] = useState(true);

  useEffect(() => {
    let stopped = false;
    let loading = false;
    let again = false;

    // At most one request at a time. A change arriving meanwhile means one more
    // afterwards, however many changes there were.
    const refresh = async (): Promise<void> => {
      if (loading) {
        again = true;
        return;
      }
      loading = true;
      do {
        again = false;
        try {
          const requestedAt = Date.now();
          const response = await api.fetchSessions({ from, to }, { limit: MAX_SESSIONS });
          if (isStopped()) return;
          const data: DayData = {
            sessions: response.sessions.reverse(),
            requestedAt,
            truncated: response.nextCursor !== null,
          };
          setLoaded({ from, data });
          setFailed(null);
        } catch (error) {
          // Not swallowed: shown on the page, next to the last good data.
          if (isStopped()) return;
          setFailed({ from, error: error instanceof Error ? error : new Error(String(error)) });
        }
      } while (needsAnother());
      loading = false;
    };
    const isStopped = (): boolean => stopped;
    const needsAnother = (): boolean => again;

    void refresh();
    const timer = isToday ? window.setInterval(() => void refresh(), LIVE_REFRESH_MS) : undefined;
    const stopStream = readStream(bridge, {
      onChanged: (change) => {
        if (change.from < to && change.to >= from) void refresh();
      },
      onReconnected: () => void refresh(),
      onConnection: setConnected,
    });
    return () => {
      stopped = true;
      window.clearInterval(timer);
      stopStream();
    };
  }, [api, bridge, from, to, isToday]);

  return {
    data: loaded?.from === from ? loaded.data : undefined,
    error: failed?.from === from ? failed.error : null,
    connected,
  };
}
