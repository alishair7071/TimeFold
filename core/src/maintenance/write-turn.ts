const WAITING = 0;
const STOP = 1;
/** Longest the worker stands aside. Only reached if a waiting writer gave up silently. */
const MAX_STAND_ASIDE_MS = 2_000;

/**
 * Whose turn it is to write, shared between core's main thread and the
 * maintenance worker.
 *
 * SQLite allows one writer at a time and hands the lock to whoever asks at the
 * right moment. The worker asks again right after each of its small transactions,
 * so without this, core's event writes could lose that race for a long time. With
 * it, the worker stands aside as soon as somebody waits: a write waits for one
 * small transaction at most.
 */
export class WriteTurn {
  readonly memory: SharedArrayBuffer;
  readonly #cells: Int32Array;

  constructor(memory = new SharedArrayBuffer(2 * Int32Array.BYTES_PER_ELEMENT)) {
    this.memory = memory;
    this.#cells = new Int32Array(memory);
  }

  // Main thread.

  beginWaiting(): void {
    Atomics.add(this.#cells, WAITING, 1);
  }

  endWaiting(): void {
    Atomics.sub(this.#cells, WAITING, 1);
    Atomics.notify(this.#cells, WAITING);
  }

  requestStop(): void {
    Atomics.store(this.#cells, STOP, 1);
  }

  clearStop(): void {
    Atomics.store(this.#cells, STOP, 0);
  }

  // Worker thread.

  get stopRequested(): boolean {
    return Atomics.load(this.#cells, STOP) === 1;
  }

  /** Blocks this thread until nobody on the main thread waits to write. */
  standAside(): void {
    const giveUpAt = Date.now() + MAX_STAND_ASIDE_MS;
    for (;;) {
      const waiting = Atomics.load(this.#cells, WAITING);
      const left = giveUpAt - Date.now();
      if (waiting === 0 || left <= 0) return;
      Atomics.wait(this.#cells, WAITING, waiting, left);
    }
  }
}
