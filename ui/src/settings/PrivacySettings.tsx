import { BUILT_IN_EXCLUSIONS, type ExcludedApp } from "@timefold/contracts";
import { Lock, X } from "lucide-react";
import { useState } from "react";
import { namedApp } from "../app-identity";
import { AppTile } from "../components/AppTile";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { CardHeading } from "../components/CardHeading";
import { Dialog } from "../components/Dialog";
import type { ApiClient } from "../create-api-client";
import { AppPicker } from "./AppPicker";
import type { SettingsSectionProps } from "./SettingsPage";

export function PrivacySettings({
  api,
  settings,
  change,
}: SettingsSectionProps & { api: ApiClient }) {
  const [adding, setAdding] = useState(false);
  const { excludedApps } = settings;

  const remove = (exe: string): void =>
    void change((current) => ({
      ...current,
      excludedApps: current.excludedApps.filter((app) => app.exe !== exe),
    }));

  return (
    <Card className="px-7 py-7">
      <CardHeading icon={Lock} tone="danger" title="Privacy" hint="Apps that are never recorded" />
      <p className="mt-4 text-body text-ink-secondary">
        Nothing of them is recorded or shown: not the app, its window titles, its text, or the time
        you spent in them. Your day simply has a gap where they were.
      </p>
      <ul className="mt-4 flex flex-wrap gap-2.5">
        {BUILT_IN_EXCLUSIONS.map((app) => (
          <li
            key={app.exe}
            className="flex items-center gap-2.5 rounded-control border border-border bg-page py-2 pr-3.5 pl-2 text-body font-medium"
          >
            <AppTile app={namedApp(app.exe)} size="sm" />
            {app.label}
            <span className="text-meta text-ink-muted">Always on</span>
          </li>
        ))}
        {excludedApps.map((app) => (
          <li
            key={app.exe}
            className="flex items-center gap-2.5 rounded-control border border-border bg-page py-2 pr-2 pl-2 text-body font-medium"
          >
            <AppTile app={namedApp(app.exe)} size="sm" />
            <span title={app.exe}>{app.label}</span>
            <button
              type="button"
              aria-label={`Record ${app.label} again`}
              title="Record it again"
              onClick={() => remove(app.exe)}
              className="grid size-6 place-items-center rounded-[7px] text-ink-muted hover:bg-border hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              <X size={14} strokeWidth={2} aria-hidden />
            </button>
          </li>
        ))}
        <li>
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="rounded-control border border-dashed border-accent/50 bg-accent-soft/40 px-4 py-2.5 text-body font-bold text-accent-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
          >
            + Add app
          </button>
        </li>
      </ul>

      {adding && (
        <AddExclusion
          api={api}
          taken={[...BUILT_IN_EXCLUSIONS, ...excludedApps].map(({ exe }) => exe)}
          onAdd={(app) =>
            change((current) => ({ ...current, excludedApps: [...current.excludedApps, app] }))
          }
          onClose={() => setAdding(false)}
        />
      )}
    </Card>
  );
}

function AddExclusion({
  api,
  taken,
  onAdd,
  onClose,
}: {
  api: ApiClient;
  taken: readonly string[];
  onAdd: (app: ExcludedApp) => Promise<boolean>;
  onClose: () => void;
}) {
  const [app, setApp] = useState<ExcludedApp | null>(null);
  const [alsoDelete, setAlsoDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (chosen: ExcludedApp): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      if (!(await onAdd(chosen))) throw new Error("the settings could not be saved");
      if (alsoDelete) await api.deleteHistory({ kind: "app", exe: chosen.exe });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    }
  };

  return (
    <Dialog title="Never record an app" onClose={onClose}>
      {app === null ? (
        <AppPicker api={api} taken={taken} onPick={setApp} />
      ) : (
        <div className="flex items-center gap-3.5 rounded-control border border-border px-3.5 py-3">
          <AppTile app={namedApp(app.exe)} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{app.label}</p>
            <p className="truncate text-meta text-ink-muted">{app.exe}</p>
          </div>
          <Button onClick={() => setApp(null)}>Change</Button>
        </div>
      )}
      {app !== null && (
        <label className="mt-5 flex cursor-pointer gap-3">
          <input
            type="checkbox"
            checked={alsoDelete}
            onChange={(event) => setAlsoDelete(event.target.checked)}
            className="mt-0.5 size-4 accent-accent"
          />
          <span>
            <span className="font-semibold">Also delete existing history for this app</span>
            <span className="mt-0.5 block text-ink-secondary">
              Removes its name, window titles, text and time from your history, leaving a gap. This
              can&apos;t be undone.
            </span>
          </span>
        </label>
      )}
      {error !== null && (
        <p role="alert" className="mt-4 text-danger-ink">
          {error}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-3">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          tone={alsoDelete ? "danger" : "primary"}
          disabled={app === null || busy}
          onClick={() => {
            if (app !== null) void add(app);
          }}
        >
          {busy ? "Working…" : alsoDelete ? "Exclude and delete" : "Exclude"}
        </Button>
      </div>
    </Dialog>
  );
}
