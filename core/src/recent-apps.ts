import { APPS_LOOKBACK_MS, type AppsResponse } from "@timefold/contracts";
import type { EventStore } from "@timefold/storage";

/** Three months of sessions take up to a second to add up. */
const CACHE_MS = 60_000;

/** The apps used in the last 90 days, most used first. */
export class RecentApps {
  readonly #store: Pick<EventStore, "summarize">;
  #cached: { at: number; apps: AppsResponse["apps"] } | null = null;

  constructor(store: Pick<EventStore, "summarize">) {
    this.#store = store;
  }

  list(now: number): AppsResponse["apps"] {
    if (this.#cached === null || now - this.#cached.at >= CACHE_MS) {
      const { apps } = this.#store.summarize({ from: now - APPS_LOOKBACK_MS, to: now });
      this.#cached = {
        at: now,
        apps: apps.flatMap(({ app, activeMs }) => (app === null ? [] : [{ app, activeMs }])),
      };
    }
    return this.#cached.apps;
  }

  clear(): void {
    this.#cached = null;
  }
}
