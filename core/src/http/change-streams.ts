import type { ServerResponse } from "node:http";
import type { StreamChanged } from "@timefold/contracts";
import type { FastifyInstance } from "fastify";
import type { Logger } from "pino";
import type { ChangeFeed } from "../change-feed.js";

const KEEP_ALIVE_MS = 15_000;
/** A reader this far behind is stuck. It reconnects and re-fetches, so nothing is lost. */
const MAX_UNSENT_BYTES = 64 * 1024;

/**
 * `GET /v1/stream`: Server-Sent Events, core to UI only. Each stored batch
 * becomes one `changed` message with its time range.
 *
 * The request guard has already checked token, Host and Origin. The UI reads
 * this with fetch(), not EventSource: EventSource can't send an Authorization
 * header, and a token in the query string would end up in logs.
 */
export class ChangeStreams {
  readonly #feed: ChangeFeed;
  readonly #log: Logger;
  readonly #open = new Set<ServerResponse>();
  #closed = false;

  constructor(feed: ChangeFeed, logger: Logger) {
    this.#feed = feed;
    this.#log = logger.child({ module: "change-streams" });
  }

  get hasClients(): boolean {
    return this.#open.size > 0;
  }

  register(app: FastifyInstance): void {
    app.get("/v1/stream", (_request, reply) => {
      if (this.#closed) return reply.code(503).send({ error: "shutting down" });

      // Take the raw response from Fastify: it would otherwise end it. The
      // guard's CORS headers were set on `reply`, so they are copied over.
      reply.hijack();
      const response = reply.raw;
      for (const [name, value] of Object.entries(reply.getHeaders())) {
        if (value !== undefined) response.setHeader(name, value);
      }
      response.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
      });
      // Sends the headers now, so the UI knows it is connected.
      response.write(": connected\n\n");
      this.#attach(response);
      return reply;
    });
  }

  /**
   * Ends every stream. Must run before the server closes: server.close() waits
   * for open responses, and these never finish on their own.
   */
  closeAll(): void {
    this.#closed = true;
    for (const response of this.#open) response.end();
  }

  #attach(response: ServerResponse): void {
    const send = (text: string): void => {
      if (response.writableLength > MAX_UNSENT_BYTES) {
        this.#log.warn("stream reader is not keeping up; disconnecting it");
        response.destroy();
        return;
      }
      response.write(text);
    };
    const unsubscribe = this.#feed.subscribe((change: StreamChanged) => {
      send(`event: changed\ndata: ${JSON.stringify(change)}\n\n`);
    });
    // A line starting with ":" is a comment. Without traffic, neither side
    // would notice a dead connection.
    const keepAlive = setInterval(() => send(": keep-alive\n\n"), KEEP_ALIVE_MS);

    this.#open.add(response);
    response.on("error", (error) => this.#log.info({ err: error }, "stream connection failed"));
    response.on("close", () => {
      clearInterval(keepAlive);
      unsubscribe();
      this.#open.delete(response);
    });
  }
}
