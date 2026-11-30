import { useCallback, useEffect, useState } from "react";

export type PollState<T> =
  | { status: "loading" }
  | { status: "ok"; data: T }
  | { status: "error"; error: Error; lastData: T | null };

/**
 * Calls `load` now and then every `intervalMs`, keeping the latest result.
 *
 * A failed poll keeps the last good data visible next to the error rather than
 * blanking the screen. Requests never overlap: the next one is scheduled only
 * after the previous one settles.
 */
export function usePolling<T>(load: () => Promise<T>, intervalMs: number): PollState<T> {
  return useRefreshablePolling(load, intervalMs)[0];
}

/** The same, plus a function that polls now instead of waiting for the next time. */
export function useRefreshablePolling<T>(
  load: () => Promise<T>,
  intervalMs: number,
): [state: PollState<T>, refresh: () => void] {
  const [state, setState] = useState<PollState<T>>({ status: "loading" });
  const [round, setRound] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    const tick = async (): Promise<void> => {
      try {
        const data = await load();
        if (!cancelled) setState({ status: "ok", data });
      } catch (error) {
        // Not swallowed: the error becomes state and is rendered to the user.
        if (!cancelled) {
          setState((previous) => ({
            status: "error",
            error: error instanceof Error ? error : new Error(String(error)),
            lastData: previous.status === "ok" ? previous.data : null,
          }));
        }
      }
      if (!cancelled) timer = window.setTimeout(() => void tick(), intervalMs);
    };
    void tick();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [load, intervalMs, round]);

  const refresh = useCallback(() => setRound((current) => current + 1), []);
  return [state, refresh];
}
