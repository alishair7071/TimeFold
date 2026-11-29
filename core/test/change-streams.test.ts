import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";
import { ChangeFeed } from "../src/change-feed.js";
import { ChangeStreams } from "../src/http/change-streams.js";
import { installRequestGuard } from "../src/http/request-guard.js";

// A real server on a real port: CORS headers, hijacking and shutdown are
// exactly the parts a mock would get wrong.
const TOKEN = "t".repeat(32);
const ORIGIN = "app://timefold";
let app: FastifyInstance;
let feed: ChangeFeed;
let streams: ChangeStreams;
let base: string;
let host = "";

beforeEach(async () => {
  app = Fastify();
  feed = new ChangeFeed();
  streams = new ChangeStreams(feed, pino({ level: "silent" }));
  installRequestGuard(app, {
    token: TOKEN,
    expectedHost: () => host,
    allowedOrigins: [ORIGIN],
  });
  streams.register(app);
  base = await app.listen({ host: "127.0.0.1", port: 0 });
  host = new URL(base).host;
});

afterEach(async () => {
  streams.closeAll();
  await app.close();
});

const open = (headers: Record<string, string> = {}) =>
  fetch(`${base}/v1/stream`, {
    headers: { Authorization: `Bearer ${TOKEN}`, Origin: ORIGIN, ...headers },
  });

describe("GET /v1/stream", () => {
  it("sends a changed message for each stored batch, with CORS headers", async () => {
    const response = await open();
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);

    const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
    expect((await reader?.read())?.value).toBe(": connected\n\n");
    expect(streams.hasClients).toBe(true);
    feed.publish({ from: 1, to: 2 });
    expect((await reader?.read())?.value).toBe('event: changed\ndata: {"from":1,"to":2}\n\n');
    await reader?.cancel();
  });

  it("applies the same token, Host and Origin checks as every route", async () => {
    expect((await open({ Authorization: "Bearer wrong" })).status).toBe(401);
    expect((await open({ Origin: "https://evil.example" })).status).toBe(403);
    expect((await fetch(`${base.replace("127.0.0.1", "localhost")}/v1/stream`)).status).toBe(403);
  });

  it("closeAll ends open streams so the server can close", async () => {
    const response = await open();
    streams.closeAll();
    const closed = app.close().then(() => "closed");
    const timeout = new Promise((resolve) => setTimeout(() => resolve("hung"), 2_000));
    expect(await Promise.race([closed, timeout])).toBe("closed");
    expect(await response.text()).toContain(": connected");
  });

  it("lets the browser POST JSON (preflight)", async () => {
    const preflight = await fetch(`${base}/v1/rollups`, {
      method: "OPTIONS",
      headers: { Origin: ORIGIN },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-methods")).toContain("POST");
    expect(preflight.headers.get("access-control-allow-headers")).toContain("Content-Type");
  });
});
