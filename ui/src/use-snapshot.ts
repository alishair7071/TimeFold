import { useEffect, useState } from "react";

/** Dragging the playhead passes many sessions; ask only for the one it rests on. */
const SETTLE_MS = 120;

export interface Loading<T> {
  /** Undefined while loading. */
  data: T | undefined;
  error: Error | null;
}

/**
 * Loads something by key, dropping answers for a key that is no longer shown.
 * `version` asks again for the same key and keeps the old data visible meanwhile.
 */
export function useLoaded<T>(
  key: string | null,
  version: number,
  load: (signal: AbortSignal) => Promise<T>,
): Loading<T> {
  const [loaded, setLoaded] = useState<{ key: string; data: T } | null>(null);
  const [failed, setFailed] = useState<{ key: string; error: Error } | null>(null);

  useEffect(() => {
    if (key === null) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      load(abort.signal)
        .then((data) => {
          setLoaded({ key, data });
          setFailed(null);
        })
        .catch((cause: unknown) => {
          if (abort.signal.aborted) return;
          setFailed({ key, error: cause instanceof Error ? cause : new Error(String(cause)) });
        });
    }, SETTLE_MS);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [key, version, load]);

  return {
    data: key !== null && loaded?.key === key ? loaded.data : undefined,
    error: key !== null && failed?.key === key ? failed.error : null,
  };
}
