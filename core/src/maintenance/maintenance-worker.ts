/**
 * A worker thread that does one maintenance job and ends. It has its own
 * database connection, so core's event loop never waits for a deletion.
 */
import { parentPort, workerData } from "node:worker_threads";
import { HistoryMaintenance } from "@timefold/storage";
import type { MaintenanceJob, WorkerInput, WorkerMessage } from "./maintenance-job.js";
import { WriteTurn } from "./write-turn.js";

class StoppedError extends Error {}

const { dbPath, memory, job } = workerData as WorkerInput;
const turn = new WriteTurn(memory);

function post(message: WorkerMessage): void {
  parentPort?.postMessage(message);
}

const maintenance = new HistoryMaintenance(dbPath, (mayStop) => {
  if (mayStop && turn.stopRequested) throw new StoppedError();
  turn.standAside();
});

try {
  post(run(job));
} catch (error) {
  if (!(error instanceof StoppedError)) throw error;
  post({ kind: "stopped" });
} finally {
  maintenance.close();
}

function run(todo: MaintenanceJob): WorkerMessage {
  const onHidden = (): void => {
    post({ kind: "hidden" });
  };
  switch (todo.kind) {
    case "prune":
      return { kind: "done", pruned: maintenance.prune(todo.options) };
    case "measure":
      return { kind: "done", breakdown: maintenance.measure() };
    case "range":
      maintenance.deleteRange(todo, onHidden);
      return { kind: "done" };
    case "app":
      maintenance.makePrivate(todo.exe, onHidden);
      return { kind: "done" };
    case "everything":
      maintenance.deleteEverything(onHidden);
      return { kind: "done" };
  }
}
