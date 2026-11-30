import type { HotkeyStatus, Settings, StorageUsage, UiBridge } from "@timefold/contracts";
import { useState } from "react";
import { Button } from "../components/Button";
import type { ApiClient } from "../create-api-client";
import type { SettingsState } from "../use-settings";
import { GeneralSettings } from "./GeneralSettings";
import { HistorySettings } from "./HistorySettings";
import { PrivacySettings } from "./PrivacySettings";
import { RecordingSettings } from "./RecordingSettings";

export interface SettingsSectionProps {
  settings: Settings;
  change: SettingsState["change"];
}

interface SettingsPageProps {
  api: ApiClient;
  bridge: UiBridge;
  state: SettingsState;
  /** Why core can't read the saved settings; null when it can. */
  unreadable: string | null;
  storage: StorageUsage | null;
  hotkey: HotkeyStatus | undefined;
  onHotkeyChange: (status: HotkeyStatus) => void;
}

export function SettingsPage({
  api,
  bridge,
  state,
  unreadable,
  storage,
  hotkey,
  onHotkeyChange,
}: SettingsPageProps) {
  const { settings, error, change } = state;
  return (
    <>
      <header className="mb-6">
        <h1 className="text-title">Settings</h1>
        <p className="mt-1.5 text-[15px] text-ink-secondary">
          Everything stays on this computer. Nothing is uploaded, ever.
        </p>
      </header>

      {unreadable !== null ? (
        <UnreadableSettings api={api} reason={unreadable} onReset={state.reload} />
      ) : (
        error !== null && (
          <p
            role="alert"
            className="mb-4 rounded-control border border-danger-border bg-danger-soft px-4 py-3 text-body text-danger-ink"
          >
            Could not {settings === null ? "load" : "save"} the settings: {error}
          </p>
        )
      )}

      {settings !== null && unreadable === null && (
        <div className="grid grid-cols-2 items-start gap-4">
          <div className="flex min-w-0 flex-col gap-4">
            <RecordingSettings settings={settings} change={change} />
            <PrivacySettings api={api} settings={settings} change={change} />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <HistorySettings settings={settings} change={change} storage={storage} />
            <GeneralSettings
              api={api}
              bridge={bridge}
              settings={settings}
              change={change}
              hotkey={hotkey}
              onHotkeyChange={onHotkeyChange}
            />
          </div>
        </div>
      )}
      {settings === null && error === null && unreadable === null && (
        <p className="py-10 text-body text-ink-muted">Loading…</p>
      )}
    </>
  );
}

/** Nothing is recorded until this is resolved: the exclusions are unknown. */
function UnreadableSettings({
  api,
  reason,
  onReset,
}: {
  api: ApiClient;
  reason: string;
  onReset: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const reset = (): void => {
    api
      .resetSettings()
      .then(onReset)
      .catch((cause: unknown) => setError(String(cause)));
  };
  return (
    <div
      role="alert"
      className="rounded-card border border-danger-border bg-danger-soft px-7 py-6 text-danger-ink"
    >
      <h2 className="text-card-title">Your saved settings can&apos;t be read</h2>
      <p className="mt-1.5 text-body">
        TimeFold is not recording, because it can&apos;t tell which apps you excluded. Resetting
        starts with the default settings: you will have to exclude your apps again. Your history is
        kept.
      </p>
      <pre className="mt-3 overflow-x-auto text-meta whitespace-pre-wrap">{reason}</pre>
      <div className="mt-4">
        <Button tone="danger" onClick={reset}>
          Reset settings
        </Button>
      </div>
      {error !== null && <p className="mt-3 text-body">{error}</p>}
    </div>
  );
}
