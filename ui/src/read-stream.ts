import { StreamChanged, type UiBridge } from "@timefold/contracts";
import { createSseParser } from "./sse-parser";

/** Core sends something at least every 15 s. Twice that in silence means a dead connection. */
const SILENCE_MS = 35_000;
const FIRST_RETRY_MS = 500;
const MAX_RETRY_MS = 10_000;

export interface StreamHandlers {
  onChanged: (change: StreamChanged) => void;
  /** Connected again after a break: anything may have changed meanwhile. */
  onReconnected: () => void;
  /** False while there is no live connection, so the page can say so. */
  onConnection: (connected: boolean) => void;
}

/**
 * Follows `GET /v1/stream` and reconnects whenever it breaks. Returns a
 * function that stops.
 *
 * fetch() with a ReadableStream, not EventSource: EventSource cannot send an
 * Authorization header, and the usual workaround, the token in the query
 * string, puts it into logs and browser history.
 */
export function readStream(bridge: UiBridge, handlers: StreamHandlers): () => void {
  const stop = new AbortController();
  void follow(bridge, handlers, stop.signal);
  return () => stop.abort();
}

async function follow(
  bridge: UiBridge,
  handlers: StreamHandlers,
  stop: AbortSignal,
): Promise<void> {
  let retryMs = FIRST_RETRY_MS;
  let connectedBefore = false;
  while (!stop.aborted) {
    try {
      await readOnce(bridge, handlers, stop, () => {
        retryMs = FIRST_RETRY_MS;
        handlers.onConnection(true);
        if (connectedBefore) handlers.onReconnected();
        connectedBefore = true;
      });
    } catch (error) {
      // Aborted by us, or any kind of broken connection: both end up below,
      // and the second is shown to the user through onConnection.
      if (!(error instanceof Error)) throw error;
    }
    // Re-read: readStream()'s caller may have aborted during the await.
    if (isAborted(stop)) return;
    handlers.onConnection(false);
    await delay(retryMs, stop);
    retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
  }
}

async function readOnce(
  bridge: UiBridge,
  handlers: StreamHandlers,
  stop: AbortSignal,
  onConnected: () => void,
): Promise<void> {
  const silence = new AbortController();
  let watchdog = window.setTimeout(() => silence.abort(), SILENCE_MS);
  try {
    const response = await fetch(`${bridge.apiBaseUrl}/v1/stream`, {
      headers: { Authorization: `Bearer ${bridge.token}` },
      signal: AbortSignal.any([stop, silence.signal]),
    });
    if (!response.ok || response.body === null) {
      throw new Error(`/v1/stream: HTTP ${String(response.status)}`);
    }
    onConnected();

    const parse = createSseParser(({ event, data }) => {
      if (event === "changed") handlers.onChanged(StreamChanged.parse(JSON.parse(data)));
    });
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(() => silence.abort(), SILENCE_MS);
      parse(value);
    }
  } finally {
    window.clearTimeout(watchdog);
  }
}

function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

function delay(ms: number, stop: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, ms);
    stop.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}
