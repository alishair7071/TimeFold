import { Worker } from "node:worker_threads";
import type { Breakdown, PruneResult } from "@timefold/storage";
import type { Logger } from "pino";
import type { MaintenanceJob, WorkerInput, WorkerMessage } from "./maintenance-job.js";
import type { WriteTurn } from "./write-turn.js";

/** From source in development; next to main.js in the production bundle. */
const WORKER_URL = new URL(
  import.meta.url.endsWith(".ts") ? "./maintenance-worker.ts" : "./maintenance-worker.js",
  import.meta.url,
);

export type MaintenanceOutcome =
  | { kind: "done"; pruned?: PruneResult; breakdown?: Breakdown }
  /** Made way for something you asked for, or for shutting down. */
  | { kind: "stopped" };

interface Waiting {
  job: MaintenanceJob;
  onHidden: () => void;
  resolve: (outcome: MaintenanceOutcome) => void;
  reject: (error: Error) => void;
}

/**
 * Runs maintenance jobs one at a time, each in a worker thread of its own, so
 * none is kept in memory for the hour between two prunes.
 *
 * What you ask for goes first: it stops a prune under way, and is never stopped
 * itself before everything you wanted deleted is deleted.
 */
export class MaintenanceRunner {
  readonly #dbPath: string;
  readonly #turn: WriteTurn;
  readonly #log: Logger;
  readonly #execArgv: string[] | undefined;
  readonly #waiting: Waiting[] = [];
  #running: { job: MaintenanceJob; ended: Promise<void> } | null = null;
  #closed = false;

  constructor(options: {
    dbPath: string;
    turn: WriteTurn;
    logger: Logger;
    /** Node flags for the worker. Default: this process's own (tsx in development). */
    execArgv?: string[];
  }) {
    this.#dbPath = options.dbPath;
    this.#turn = options.turn;
    this.#log = options.logger.child({ module: "maintenance" });
    this.#execArgv = options.execArgv;
  }

  /** Something is being deleted, or about to be. */
  get cleaning(): boolean {
    const jobs = this.#waiting.map(({ job }) => job);
    if (this.#running !== null) jobs.push(this.#running.job);
    return jobs.some(({ kind }) => kind !== "measure");
  }

  run(job: MaintenanceJob, onHidden: () => void = () => undefined): Promise<MaintenanceOutcome> {
    if (this.#closed) return Promise.resolve({ kind: "stopped" });
    return new Promise((resolve, reject) => {
      const entry = { job, onHidden, resolve, reject };
      if (isAutomatic(job)) {
        this.#waiting.push(entry);
      } else {
        const firstAutomatic = this.#waiting.findIndex((other) => isAutomatic(other.job));
        this.#waiting.splice(
          firstAutomatic === -1 ? this.#waiting.length : firstAutomatic,
          0,
          entry,
        );
        // Also one of yours that is only cleaning up: the next prune goes on with that.
        if (this.#running !== null) this.#turn.requestStop();
      }
      this.#next();
    });
  }

  /** Stops what may be stopped and waits for the rest. */
  async close(): Promise<void> {
    this.#closed = true;
    for (const { resolve } of this.#waiting.splice(0)) resolve({ kind: "stopped" });
    this.#turn.requestStop();
    await this.#running?.ended;
  }

  #next(): void {
    if (this.#running !== null) return;
    const entry = this.#waiting.shift();
    if (entry === undefined) return;

    const startedAt = performance.now();
    this.#turn.clearStop();
    if (this.#closed) this.#turn.requestStop();
    const ended = this.#work(entry).then((outcome) => {
      this.#running = null;
      if (outcome instanceof Error) {
        this.#log.error({ err: outcome, kind: entry.job.kind }, "maintenance failed");
        entry.reject(outcome);
      } else {
        const ms = Math.round(performance.now() - startedAt);
        this.#log.info({ kind: entry.job.kind, outcome, ms }, "maintenance finished");
        entry.resolve(outcome);
      }
      this.#next();
    });
    this.#running = { job: entry.job, ended };
  }

  /** Never rejects: an error is a result here. */
  #work({ job, onHidden }: Waiting): Promise<MaintenanceOutcome | Error> {
    return new Promise((resolve) => {
      const workerData: WorkerInput = { dbPath: this.#dbPath, memory: this.#turn.memory, job };
      const worker = new Worker(WORKER_URL, {
        workerData,
        ...(this.#execArgv === undefined ? {} : { execArgv: this.#execArgv }),
      });
      let result: MaintenanceOutcome | Error = new Error("the worker ended without an answer");
      worker.on("message", (message: WorkerMessage) => {
        if (message.kind === "hidden") onHidden();
        else result = message;
      });
      worker.on("error", (error) => {
        result = error instanceof Error ? error : new Error(String(error));
      });
      // Only now has its database connection been closed.
      worker.on("exit", () => {
        resolve(result);
      });
    });
  }
}

function isAutomatic({ kind }: MaintenanceJob): boolean {
  return kind === "prune" || kind === "measure";
}
