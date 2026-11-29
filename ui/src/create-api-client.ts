import {
  EventsResponse,
  SessionsResponse,
  StatusResponse,
  SummaryResponse,
  type UiBridge,
} from "@timefold/contracts";
import type { TimeRange } from "./local-time";

export interface ApiClient {
  fetchEvents(limit: number): Promise<EventsResponse>;
  fetchStatus(): Promise<StatusResponse>;
  fetchSummary(range: TimeRange): Promise<SummaryResponse>;
  fetchSessions(range: TimeRange, limit: number): Promise<SessionsResponse>;
}

/**
 * The UI's only door to data: HTTP to core. Responses are validated against the
 * same contracts core used to build them, so a mismatch between the UI and core
 * versions shows up as one clear error instead of undefined fields in the list.
 */
export function createApiClient(bridge: UiBridge): ApiClient {
  async function get<T>(path: string, schema: { parse: (data: unknown) => T }): Promise<T> {
    // apiBaseUrl comes verbatim from core's handshake, so the Host header the
    // browser sends matches exactly what core's guard expects.
    const response = await fetch(`${bridge.apiBaseUrl}${path}`, {
      headers: { Authorization: `Bearer ${bridge.token}` },
    });
    if (!response.ok) {
      throw new Error(`${path}: HTTP ${String(response.status)}`);
    }
    return schema.parse(await response.json());
  }

  return {
    fetchEvents: (limit) => get(`/v1/events?limit=${String(limit)}`, EventsResponse),
    fetchStatus: () => get("/v1/status", StatusResponse),
    fetchSummary: ({ from, to }) =>
      get(`/v1/summary?from=${String(from)}&to=${String(to)}`, SummaryResponse),
    fetchSessions: ({ from, to }, limit) =>
      get(
        `/v1/sessions?from=${String(from)}&to=${String(to)}&limit=${String(limit)}`,
        SessionsResponse,
      ),
  };
}
