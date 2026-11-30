import type { HotkeyStatus, LoginItem, UiBridge } from "@timefold/contracts";
import { useEffect, useState } from "react";
import { Card } from "../components/Card";
import { SettingRow } from "../components/SettingRow";
import { Toggle } from "../components/Toggle";
import type { ApiClient } from "../create-api-client";
import { DeleteHistory } from "./DeleteHistory";
import { HotkeyRecorder } from "./HotkeyRecorder";
import type { SettingsSectionProps } from "./SettingsPage";

export function GeneralSettings({
  api,
  bridge,
  settings,
  change,
  hotkey,
  onHotkeyChange,
}: SettingsSectionProps & {
  api: ApiClient;
  bridge: UiBridge;
  hotkey: HotkeyStatus | undefined;
  onHotkeyChange: (status: HotkeyStatus) => void;
}) {
  return (
    <Card className="px-7 pt-7 pb-6">
      <h2 className="text-card-title">General</h2>
      <div className="mt-1">
        <HotkeyRecorder
          saved={settings.hotkey}
          status={hotkey}
          register={bridge.setHotkey}
          save={(next) => change((current) => ({ ...current, hotkey: next }))}
          onChange={onHotkeyChange}
        />
        <StartWithWindows bridge={bridge} />
      </div>
      <DeleteHistory api={api} />
    </Card>
  );
}

/** Shows what Windows says, never a copy: Task Manager can switch it off too. */
function StartWithWindows({ bridge }: { bridge: UiBridge }) {
  const { getLoginItem, setLoginItem } = bridge;
  const [item, setItem] = useState<LoginItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (getLoginItem === undefined) return;
    const read = (): void => {
      getLoginItem()
        .then(setItem)
        .catch((cause: unknown) => setError(String(cause)));
    };
    read();
    // Back from Task Manager, for example.
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [getLoginItem]);

  const unavailable =
    getLoginItem === undefined || setLoginItem === undefined
      ? "Only in the TimeFold app"
      : item?.available === false
        ? "Only in the installed app"
        : null;

  return (
    <SettingRow
      label="Start with Windows"
      {...(error !== null || unavailable !== null ? { hint: error ?? unavailable ?? "" } : {})}
    >
      <Toggle
        label="Start with Windows"
        checked={item?.enabled ?? false}
        disabled={unavailable !== null || item === null}
        onChange={(enabled) => {
          setLoginItem?.(enabled)
            .then(setItem)
            .catch((cause: unknown) => setError(String(cause)));
        }}
      />
    </SettingRow>
  );
}
