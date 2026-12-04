import {
  AppsResponse,
  EventsResponse,
  HistoryDeletionResponse,
  PauseResponse,
  RollupsResponse,
  SearchResponse,
  Session,
  SessionSnapshotResponse,
  SessionsResponse,
  SettingsDocument,
  SnapshotResponse,
  StatusResponse,
  StorageUsage,
  SummaryResponse,
  type HistoryDeletion,
  type UiBridge,
} from "@timefold/contracts";
import type { TimeRange } from "./local-time";

export interface SessionsOptions {
  limit: number;
  /** "<startedAt>:<id>". `after` returns oldest first. At most one of the two. */
  before?: string;
  after?: string;
}

export interface SearchOptions {
  q: string;
  from?: number | undefined;
  app?: string | undefined;
  cursor?: string | undefined;
}

export interface ApiClient {
  fetchEvents(limit: number): Promise<EventsResponse>;
  fetchStatus(): Promise<StatusResponse>;
  fetchSummary(range: TimeRange): Promise<SummaryResponse>;
  fetchSessions(range: TimeRange, options: SessionsOptions): Promise<SessionsResponse>;
  /** One session, by the id of the focus event that began it. 404 if it is gone. */
  fetchSession(id: number, signal: AbortSignal): Promise<Session>;
  fetchRollups(boundaries: readonly number[]): Promise<RollupsResponse>;
  search(options: SearchOptions, signal: AbortSignal): Promise<SearchResponse>;
  /** A captured text, with the words of `q` marked. */
  fetchSnapshot(id: number, q: string, signal: AbortSignal): Promise<SnapshotResponse>;
  fetchSessionSnapshot(sessionId: number, signal: AbortSignal): Promise<SessionSnapshotResponse>;
  /** The app's own icon as PNG, or null if it has none. */
  fetchAppIcon(app: string): Promise<Blob | null>;
  /** The apps used in the last 90 days. */
  fetchApps(): Promise<AppsResponse>;
  fetchSettings(): Promise<SettingsDocument>;
  /** Rejects with an HttpError of status 409 if they changed meanwhile. */
  saveSettings(document: SettingsDocument): Promise<SettingsDocument>;
  resetSettings(): Promise<SettingsDocument>;
  fetchStorage(): Promise<StorageUsage>;
  /** `null`: until resumed. */
  pause(durationMs: number | null): Promise<PauseResponse>;
  resume(): Promise<PauseResponse>;
  deleteHistory(deletion: HistoryDeletion): Promise<HistoryDeletionResponse>;
}

export class HttpError extends Error {
  readonly status: number;

  constructor(path: string, status: number) {
    super(`${path}: HTTP ${String(status)}`);
    this.name = "HttpError";
    this.status = status;
  }
}

interface RequestOptions {
  /** Default: POST with a body, GET without. */
  method?: "POST" | "PUT";
  body?: unknown;
  signal?: AbortSignal;
}

/**
 * The UI's only door to data: HTTP to core. Responses are validated against the
 * same contracts core used to build them, so a mismatch between the UI and core
 * versions shows up as one clear error instead of undefined fields in the list.
 */
export function createApiClient(bridge: UiBridge): ApiClient {
  async function request<T>(
    path: string,
    schema: { parse: (data: unknown) => T },
    { method, body, signal }: RequestOptions = {},
  ): Promise<T> {
    // apiBaseUrl comes verbatim from core's handshake, so the Host header the
    // browser sends matches exactly what core's guard expects.
    const response = await fetch(`${bridge.apiBaseUrl}${path}`, {
      headers: {
        Authorization: `Bearer ${bridge.token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      method: method ?? (body === undefined ? "GET" : "POST"),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal === undefined ? {} : { signal }),
    });
    if (!response.ok) {
      // The path without its query: what you searched for stays out of messages.
      throw new HttpError(path.split("?")[0] ?? path, response.status);
    }
    return schema.parse(await response.json());
  }

  /** "?a=1&b=2", leaving out what is undefined. */
  function query(values: Record<string, string | number | undefined>): string {
    const entries = Object.entries(values).flatMap(([key, value]) =>
      value === undefined ? [] : [[key, String(value)]],
    );
    return `?${new URLSearchParams(entries).toString()}`;
  }

  return {
    fetchEvents: (limit) => request(`/v1/events${query({ limit })}`, EventsResponse),
    fetchStatus: () => request("/v1/status", StatusResponse),
    fetchSummary: ({ from, to }) => request(`/v1/summary${query({ from, to })}`, SummaryResponse),
    fetchSessions: ({ from, to }, { limit, before, after }) =>
      request(`/v1/sessions${query({ from, to, limit, before, after })}`, SessionsResponse),
    fetchSession: (id, signal) => request(`/v1/sessions/${String(id)}`, Session, { signal }),
    fetchRollups: (boundaries) => request("/v1/rollups", RollupsResponse, { body: { boundaries } }),
    search: ({ q, from, app, cursor }, signal) =>
      request(`/v1/search${query({ q, from, app, cursor })}`, SearchResponse, { signal }),
    fetchSnapshot: (id, q, signal) =>
      request(`/v1/snapshots/${String(id)}${query({ q })}`, SnapshotResponse, { signal }),
    fetchSessionSnapshot: (sessionId, signal) =>
      request(`/v1/sessions/${String(sessionId)}/snapshot`, SessionSnapshotResponse, { signal }),
    fetchAppIcon: async (app) => {
      const response = await fetch(`${bridge.apiBaseUrl}/v1/app-icon${query({ app })}`, {
        headers: { Authorization: `Bearer ${bridge.token}` },
      });
      if (!response.ok) throw new HttpError("/v1/app-icon", response.status);
      return response.status === 204 ? null : response.blob();
    },
    fetchApps: () => request("/v1/apps", AppsResponse),
    fetchSettings: () => request("/v1/settings", SettingsDocument),
    saveSettings: (document) =>
      request("/v1/settings", SettingsDocument, { method: "PUT", body: document }),
    resetSettings: () => request("/v1/settings/reset", SettingsDocument, { method: "POST" }),
    fetchStorage: () => request("/v1/storage", StorageUsage),
    pause: (durationMs) => request("/v1/pause", PauseResponse, { body: { durationMs } }),
    resume: () => request("/v1/resume", PauseResponse, { method: "POST" }),
    deleteHistory: (deletion) =>
      request("/v1/history/delete", HistoryDeletionResponse, { body: deletion }),
  };
}
