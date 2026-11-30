import type { Settings, StorageUsage } from "@timefold/contracts";
import { Clock } from "lucide-react";
import { useState } from "react";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { CardHeading } from "../components/CardHeading";
import { Dialog } from "../components/Dialog";
import { Slider } from "../components/Slider";
import { formatBytes } from "../format-bytes";
import {
  ACTIVITY_DAYS,
  deletesMore,
  formatDays,
  LIMIT_GB,
  TEXT_DAYS,
  withActivityDays,
  withTextDays,
  type Retention,
} from "./retention";
import type { SettingsSectionProps } from "./SettingsPage";
import { StorageBar } from "./StorageBar";

export function HistorySettings({
  settings,
  change,
  storage,
}: SettingsSectionProps & { storage: StorageUsage | null }) {
  // While dragging, and while asking; null shows what is saved.
  const [draft, setDraft] = useState<Retention | null>(null);
  const [asking, setAsking] = useState(false);
  const shown = draft ?? retentionOf(settings);

  const save = async (next: Retention): Promise<void> => {
    await change((current) => ({ ...current, ...next }));
    setDraft(null);
    setAsking(false);
  };
  const commit = (next: Retention): void => {
    const used = storage?.databaseBytes ?? 0;
    if (deletesMore(next, retentionOf(settings), used)) {
      setDraft(next);
      setAsking(true);
    } else {
      void save(next);
    }
  };
  const cancel = (): void => {
    setDraft(null);
    setAsking(false);
  };

  return (
    <Card className="px-7 py-7">
      <CardHeading
        icon={Clock}
        tone="accent"
        title="Keep history"
        hint="Older history is deleted automatically"
      />
      <div className="mt-6 flex flex-col gap-6">
        <Slider
          label="Screen text"
          steps={TEXT_DAYS}
          value={shown.textRetentionDays}
          format={formatDays}
          onChange={(days) => setDraft(withTextDays(shown, days))}
          onCommit={(days) => commit(withTextDays(shown, days))}
        />
        <Slider
          label="Activity log"
          steps={ACTIVITY_DAYS}
          value={shown.activityRetentionDays}
          format={formatDays}
          onChange={(days) => setDraft(withActivityDays(shown, days))}
          onCommit={(days) => commit(withActivityDays(shown, days))}
        />
        <Slider
          label="Storage limit"
          steps={LIMIT_GB}
          value={shown.storageLimitGb}
          format={(gb) => `${String(gb)} GB`}
          onChange={(storageLimitGb) => setDraft({ ...shown, storageLimitGb })}
          onCommit={(storageLimitGb) => commit({ ...shown, storageLimitGb })}
        />
        {storage !== null && <StorageBar storage={storage} />}
      </div>

      {asking && (
        <Dialog title="Delete older history?" onClose={cancel}>
          <p className="text-ink-secondary">
            This keeps screen text for <b>{formatDays(shown.textRetentionDays)}</b> and the activity
            log for <b>{formatDays(shown.activityRetentionDays)}</b>, in at most{" "}
            <b>{formatBytes(shown.storageLimitGb * 1_000_000_000)}</b>. Anything beyond that is
            deleted now, and can&apos;t be brought back. Pinned moments are kept.
          </p>
          <div className="mt-6 flex justify-end gap-3">
            <Button onClick={cancel}>Cancel</Button>
            <Button tone="danger" onClick={() => void save(shown)}>
              Delete older history
            </Button>
          </div>
        </Dialog>
      )}
    </Card>
  );
}

function retentionOf({
  textRetentionDays,
  activityRetentionDays,
  storageLimitGb,
}: Settings): Retention {
  return { textRetentionDays, activityRetentionDays, storageLimitGb };
}
