import type { Settings, SettingsDocument } from "@timefold/contracts";
import { useCallback, useEffect, useState } from "react";
import { HttpError, type ApiClient } from "./create-api-client";

const CONFLICT = 409;

export interface SettingsState {
  settings: Settings | null;
  /** Why loading or the last save failed; null when all is well. */
  error: string | null;
  /**
   * Applies a change on top of the current settings. False if it wasn't saved, in
   * which case `error` says why and the settings shown are the real ones.
   */
  change: (change: (current: Settings) => Settings) => Promise<boolean>;
  reload: () => Promise<void>;
}

/** The settings, as core has them. Also changed from the tray, so `version` reloads. */
export function useSettings(api: ApiClient, version: unknown): SettingsState {
  const [document, setDocument] = useState<SettingsDocument | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    try {
      setDocument(await api.fetchSettings());
      setError(null);
    } catch (cause) {
      setError(messageOf(cause));
    }
  }, [api]);
  useEffect(() => {
    let cancelled = false;
    api
      .fetchSettings()
      .then((loaded) => {
        if (cancelled) return;
        setDocument(loaded);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(messageOf(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [api, version]);

  const change = useCallback(
    async (apply: (current: Settings) => Settings): Promise<boolean> => {
      try {
        const current = document ?? (await api.fetchSettings());
        setDocument(await saveOnTop(api, current, apply));
        setError(null);
        return true;
      } catch (cause) {
        await reload();
        setError(messageOf(cause));
        return false;
      }
    },
    [api, document, reload],
  );

  return { settings: document?.settings ?? null, error, change, reload };
}

/** If the tray changed something meanwhile, applies the change to that instead. */
async function saveOnTop(
  api: ApiClient,
  current: SettingsDocument,
  apply: (current: Settings) => Settings,
): Promise<SettingsDocument> {
  try {
    return await api.saveSettings({ ...current, settings: apply(current.settings) });
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== CONFLICT) throw error;
    const latest = await api.fetchSettings();
    return api.saveSettings({ ...latest, settings: apply(latest.settings) });
  }
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
