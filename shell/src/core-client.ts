import {
  PauseResponse,
  SettingsDocument,
  StatusResponse,
  type CoreHandshake,
  type Settings,
} from "@timefold/contracts";

/** The shell's few requests to core. Every one rejects if core doesn't do it. */
export interface CoreClient {
  status(): Promise<StatusResponse>;
  settings(): Promise<SettingsDocument>;
  /** Changes some settings, on top of whatever they are at that moment. */
  changeSettings(change: Partial<Settings>): Promise<SettingsDocument>;
  /** `null`: until resumed. */
  pause(durationMs: number | null): Promise<void>;
  resume(): Promise<void>;
}

export function createCoreClient({
  apiBaseUrl,
  token,
}: Pick<CoreHandshake, "apiBaseUrl" | "token">): CoreClient {
  const request = async <T>(
    path: string,
    schema: { parse: (data: unknown) => T },
    init: { method?: "POST" | "PUT"; body?: unknown } = {},
  ): Promise<T> => {
    const response = await fetch(`${apiBaseUrl}${path}`, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    if (!response.ok) throw new Error(`${path}: HTTP ${String(response.status)}`);
    return schema.parse(await response.json());
  };
  const settings = () => request("/v1/settings", SettingsDocument);

  return {
    status: () => request("/v1/status", StatusResponse),
    settings,
    changeSettings: async (change) => {
      const current = await settings();
      return request("/v1/settings", SettingsDocument, {
        method: "PUT",
        body: { ...current, settings: { ...current.settings, ...change } },
      });
    },
    pause: async (durationMs) => {
      await request("/v1/pause", PauseResponse, { method: "POST", body: { durationMs } });
    },
    resume: async () => {
      await request("/v1/resume", PauseResponse, { method: "POST" });
    },
  };
}
