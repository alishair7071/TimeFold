import type { SearchResponse, SearchResult } from "@timefold/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiClient, SearchOptions } from "./create-api-client";
import { queryState } from "./search-text";

const DEBOUNCE_MS = 200;

export interface SearchState {
  /** Null until something has been found (or not found) for the current words. */
  results: SearchResult[] | null;
  /** True while a newer answer is on its way; the previous results stay visible. */
  busy: boolean;
  error: Error | null;
  ignoredTerms: string[];
  capped: boolean;
  hasMore: boolean;
  loadMore: () => void;
}

interface Loaded {
  key: string;
  results: SearchResult[];
  last: SearchResponse;
}

/** Searches as you type: waits 200 ms, and gives up on the search before. */
export function useSearch(api: ApiClient, options: SearchOptions): SearchState {
  const { q, from, app } = options;
  const key = JSON.stringify([q, from, app]);
  const ready = queryState(q) === "ready";
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<{ key: string; error: Error } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // Cancels a "load more" that the next search has made pointless.
  const more = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!ready) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      api
        .search({ q, from, app }, abort.signal)
        .then((last) => {
          setLoaded({ key, results: last.results, last });
          setFailed(null);
        })
        .catch((cause: unknown) => {
          if (abort.signal.aborted) return;
          setFailed({ key, error: cause instanceof Error ? cause : new Error(String(cause)) });
        });
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
      more.current?.abort();
    };
  }, [api, q, from, app, key, ready]);

  const cursor = loaded?.key === key ? loaded.last.nextCursor : null;
  const loadMore = useCallback(() => {
    if (cursor === null) return;
    const abort = new AbortController();
    more.current?.abort();
    more.current = abort;
    setLoadingMore(true);
    api
      .search({ q, from, app, cursor }, abort.signal)
      .then((last) => {
        setLoaded((before) =>
          before?.key === key
            ? { key, results: [...before.results, ...last.results], last }
            : before,
        );
      })
      .catch((cause: unknown) => {
        if (abort.signal.aborted) return;
        setFailed({ key, error: cause instanceof Error ? cause : new Error(String(cause)) });
      })
      .finally(() => setLoadingMore(false));
  }, [api, q, from, app, cursor, key]);

  const error = failed?.key === key ? failed.error : null;
  return {
    results: ready ? (loaded?.results ?? null) : null,
    busy: ready && error === null && (loaded?.key !== key || loadingMore),
    error: ready ? error : null,
    ignoredTerms: loaded?.key === key ? loaded.last.ignoredTerms : [],
    capped: loaded?.key === key && loaded.last.capped,
    hasMore: cursor !== null,
    loadMore,
  };
}
