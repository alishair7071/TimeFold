import type { StreamChanged } from "@timefold/contracts";

type Listener = (change: StreamChanged) => void;

/**
 * Announces every batch of events once it is stored: to the UI streams, and to
 * the rollup cache, which must forget what the batch made wrong.
 */
export class ChangeFeed {
  readonly #listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  publish(change: StreamChanged): void {
    for (const listener of this.#listeners) listener(change);
  }
}
