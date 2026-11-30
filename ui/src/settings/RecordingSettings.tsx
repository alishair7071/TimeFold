import { CircleDot } from "lucide-react";
import { Card } from "../components/Card";
import { CardHeading } from "../components/CardHeading";
import { SettingRow } from "../components/SettingRow";
import { Toggle } from "../components/Toggle";
import type { SettingsSectionProps } from "./SettingsPage";

export function RecordingSettings({ settings, change }: SettingsSectionProps) {
  return (
    <Card className="px-7 pt-7 pb-2">
      <CardHeading
        icon={CircleDot}
        tone="success"
        title="Recording"
        hint="What TimeFold captures and when"
      />
      <div className="mt-4 border-t border-border">
        <SettingRow
          label="Read text on screen"
          hint="So you can search for what a page said, after five seconds on it"
        >
          <Toggle
            label="Read text on screen"
            checked={settings.textReadingEnabled}
            onChange={(textReadingEnabled) =>
              void change((current) => ({ ...current, textReadingEnabled }))
            }
          />
        </SettingRow>
        <SettingRow
          label="Pause when the screen is locked"
          hint={
            settings.pauseOnLock
              ? "Resumes when you sign back in"
              : "Off: time runs on until you have been away for three minutes"
          }
        >
          <Toggle
            label="Pause when the screen is locked"
            checked={settings.pauseOnLock}
            onChange={(pauseOnLock) => void change((current) => ({ ...current, pauseOnLock }))}
          />
        </SettingRow>
      </div>
    </Card>
  );
}
