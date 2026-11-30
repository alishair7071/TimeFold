import type { Breakdown, PruneOptions, PruneResult } from "@timefold/storage";

/** What the maintenance worker can be asked to do. */
export type MaintenanceJob =
  | { kind: "prune"; options: PruneOptions }
  | { kind: "measure" }
  | { kind: "range"; from: number; to: number }
  | { kind: "app"; exe: string }
  | { kind: "everything" };

export interface WorkerInput {
  dbPath: string;
  memory: SharedArrayBuffer;
  job: MaintenanceJob;
}

export type WorkerMessage =
  /** What was to be deleted can't be seen any more; cleaning up goes on. */
  | { kind: "hidden" }
  | { kind: "stopped" }
  | { kind: "done"; pruned?: PruneResult; breakdown?: Breakdown };
