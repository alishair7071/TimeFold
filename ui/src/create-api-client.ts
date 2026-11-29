import {
  EventsResponse,
  RollupsResponse,
  SessionsResponse,
  StatusResponse,
  SummaryResponse,
  type UiBridge,
} from "@timefold/contracts";
import type { TimeRange } from "./local-time";

export interface SessionsOptions {
  limit: number;
  /** "<startedAt>:<id>". `after` returns oldest first. At most one of the two. */
  before?: string;
  after?: string;
}

export interface ApiClient {
  fetchEvents(limit: number): Promise<EventsResponse>;
  fetchStatus(): Promise<StatusResponse>;
  fetchSummary(range: TimeRange): Promise<SummaryResponse>;
  fetchSessions(range: TimeRange, options: SessionsOptions): Promise<SessionsResponse>;
  fetchRollups(boundaries: readonly number[]): Promise<RollupsResponse>;
  /** The app's own icon as PNG, or null if it has none. */
  fetchAppIcon(app: string): Promise<Blob | null>;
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
    body?: unknown,
  ): Promise<T> {
    // apiBaseUrl comes verbatim from core's handshake, so the Host header the
    // browser sends matches exactly what core's guard expects.
    const response = await fetch(`${bridge.apiBaseUrl}${path}`, {
      headers: {
        Authorization: `Bearer ${bridge.token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      throw new Error(`${path}: HTTP ${String(response.status)}`);
    }
    return schema.parse(await response.json());
  }

  return {
    fetchEvents: (limit) => request(`/v1/events?limit=${String(limit)}`, EventsResponse),
    fetchStatus: () => request("/v1/status", StatusResponse),
    fetchSummary: ({ from, to }) =>
      request(`/v1/summary?from=${String(from)}&to=${String(to)}`, SummaryResponse),
    fetchSessions: ({ from, to }, { limit, before, after }) => {
      const query = new URLSearchParams({
        from: String(from),
        to: String(to),
        limit: String(limit),
        ...(before === undefined ? {} : { before }),
        ...(after === undefined ? {} : { after }),
      });
      return request(`/v1/sessions?${query.toString()}`, SessionsResponse);
    },
    fetchRollups: (boundaries) => request("/v1/rollups", RollupsResponse, { boundaries }),
    fetchAppIcon: async (app) => {
      const response = await fetch(
        `${bridge.apiBaseUrl}/v1/app-icon?${new URLSearchParams({ app }).toString()}`,
        { headers: { Authorization: `Bearer ${bridge.token}` } },
      );
      if (!response.ok) throw new Error(`/v1/app-icon: HTTP ${String(response.status)}`);
      return response.status === 204 ? null : response.blob();
    },
  };
}
