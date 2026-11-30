import type { HistoryDeletion, Pause } from "@timefold/contracts";
import type { AppIcons } from "../app-icons.js";
import type { EventBatcher } from "../event-batcher.js";
import type { EventGate } from "../event-gate.js";
import type { MaintenanceJob } from "./maintenance-job.js";
import type { MaintenanceRunner } from "./maintenance-runner.js";

export interface HistoryEraserOptions {
  runner: MaintenanceRunner;
  gate: EventGate;
  batcher: EventBatcher;
  icons: Pick<AppIcons, "remove" | "removeAll">;
  pause: () => Pause | null;
  /** Asks capture which window is in front. */
  refocus: (ts: number) => void;
  onDeleted: () => void;
  now?: () => number;
}

/**
 * Deletes history you asked to delete. Each method resolves once none of it can
 * be seen any more; the search index and the file are cleaned up after that.
 *
 * Three things have to be true together, or something survives:
 * - events still in memory are written first, so that the deletion finds them
 * - events still on their way from capture are turned away (EventGate)
 * - capture then says which window is in front: the focus event that said so
 *   may just have been deleted, and without one nothing is counted
 */
export class HistoryEraser {
  readonly #options: HistoryEraserOptions;
  readonly #now: () => number;

  constructor(options: HistoryEraserOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  async erase(deletion: HistoryDeletion): Promise<void> {
    switch (deletion.kind) {
      case "recent":
        return this.#range(this.#now() - deletion.ms);
      case "app":
        return this.#app(deletion.exe);
      case "everything":
        return this.#everything();
    }
  }

  async #range(from: number): Promise<void> {
    const { gate, batcher, refocus } = this.#options;
    const to = this.#now();
    gate.turnAway({ from, to });
    await batcher.flush();
    await this.#hidden({ kind: "range", from, to });
    refocus(to);
  }

  /** The app is excluded by now, so EventGate lets nothing new through. */
  async #app(exe: string): Promise<void> {
    const { batcher, icons } = this.#options;
    await batcher.flush();
    await icons.remove(exe);
    await this.#hidden({ kind: "app", exe });
  }

  async #everything(): Promise<void> {
    const { gate, batcher, icons, pause, refocus } = this.#options;
    gate.turnAway({ from: 0, to: Number.MAX_SAFE_INTEGER });
    await batcher.flush();
    await icons.removeAll();
    let now: number;
    try {
      await this.#hidden({ kind: "everything" });
    } finally {
      now = this.#now();
      gate.turnAway({ from: 0, to: now });
    }
    // A pause goes on, and the event that says so is gone.
    if (pause() !== null) batcher.add({ type: "capture_paused", ts: now });
    refocus(now);
  }

  #hidden(job: MaintenanceJob): Promise<void> {
    const { runner, onDeleted } = this.#options;
    return new Promise((resolve, reject) => {
      const finished = (): void => {
        onDeleted();
        resolve();
      };
      runner.run(job, finished).then((outcome) => {
        // "stopped" can also mean it never began: TimeFold is shutting down.
        if (outcome.kind === "done") finished();
        else reject(new Error("stopped before anything was deleted"));
      }, reject);
    });
  }
}
