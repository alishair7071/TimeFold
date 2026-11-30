import type { CaptureControl, NewEvent, Pause } from "@timefold/contracts";
import type { EventStore } from "@timefold/storage";
import type { Logger } from "pino";
import type { EventGate } from "./event-gate.js";
import type { StoreWriter } from "./store-writer.js";

/**
 * How often the end of a pause is checked. Polled rather than one long timer:
 * after the machine slept through the end, a long timer fires late.
 */
const CHECK_MS = 1_000;

export interface PauseServiceOptions {
  store: Pick<EventStore, "pause" | "setPause">;
  writer: StoreWriter;
  gate: EventGate;
  addEvent: (event: NewEvent) => void;
  send: (control: CaptureControl) => void;
  logger: Logger;
  now?: () => number;
}

/**
 * Pausing recording, for a while or until resumed. The pause is stored, so it
 * survives restarts of TimeFold and of the machine.
 */
export class PauseService {
  readonly #options: PauseServiceOptions;
  readonly #now: () => number;
  readonly #log: Logger;
  #pause: Pause | null = null;
  #timer: NodeJS.Timeout | null = null;
  /** Changes happen one after the other: each waits for the database. */
  #last: Promise<unknown> = Promise.resolve();

  constructor(options: PauseServiceOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    this.#log = options.logger.child({ module: "pause" });
  }

  get current(): Pause | null {
    return this.#pause;
  }

  /** Before capture starts: a pause from before the restart goes on, or ended meanwhile. */
  async start(): Promise<void> {
    this.#pause = this.#options.store.pause();
    if (this.#pause !== null) {
      this.#options.gate.pause(this.#pause.since);
      if (this.#isOver()) {
        await this.resume();
      } else {
        // Said again, in case the first time never reached the disk.
        this.#options.addEvent({ type: "capture_paused", ts: this.#now() });
      }
    }
    this.#timer = setInterval(() => {
      if (!this.#isOver()) return;
      this.resume().catch((error: unknown) => {
        this.#log.error({ err: error }, "could not resume; trying again");
      });
    }, CHECK_MS);
  }

  stop(): void {
    if (this.#timer !== null) clearInterval(this.#timer);
  }

  /** Also changes the end of a pause under way. */
  pause(durationMs: number | null): Promise<Pause> {
    return this.#inOrder(async () => {
      const now = this.#now();
      const pause = {
        since: this.#pause?.since ?? now,
        until: durationMs === null ? null : now + durationMs,
      };
      const { store, writer, gate, addEvent, send } = this.#options;
      await writer.run(() => {
        store.setPause(pause);
      });
      const isNew = this.#pause === null;
      this.#pause = pause;
      if (isNew) {
        gate.pause(pause.since);
        addEvent({ type: "capture_paused", ts: pause.since });
        send({ v: 1, type: "pause", ts: pause.since });
      }
      this.#log.info({ until: pause.until }, "recording paused");
      return pause;
    });
  }

  resume(): Promise<void> {
    return this.#inOrder(async () => {
      if (this.#pause === null) return;
      const { store, writer, gate, addEvent, send } = this.#options;
      await writer.run(() => {
        store.setPause(null);
      });
      this.#pause = null;
      const now = this.#now();
      gate.resume(now);
      // Before capture answers, so that its focus event comes after this.
      addEvent({ type: "capture_resumed", ts: now });
      send({ v: 1, type: "resume", ts: now });
      this.#log.info("recording resumed");
    });
  }

  #isOver(): boolean {
    const until = this.#pause?.until ?? null;
    return until !== null && until <= this.#now();
  }

  #inOrder<T>(change: () => Promise<T>): Promise<T> {
    const result = this.#last.then(change);
    // The next change must run even if this one failed; the caller hears of it.
    this.#last = result.catch(() => undefined);
    return result;
  }
}
