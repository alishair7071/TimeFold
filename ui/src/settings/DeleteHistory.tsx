import type { HistoryDeletion } from "@timefold/contracts";
import { useState } from "react";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import type { ApiClient } from "../create-api-client";

const HOUR_MS = 60 * 60 * 1000;
const CONFIRMATION = "DELETE";

type Choice = "hour" | "everything";

const CHOICE: Record<Choice, { title: string; text: string; button: string; done: string }> = {
  hour: {
    title: "Delete the last hour?",
    text: "Everything recorded in the last 60 minutes is deleted, pinned moments included. This can't be undone.",
    button: "Delete the last hour",
    done: "The last hour was deleted.",
  },
  everything: {
    title: "Delete everything?",
    text: "All recorded activity, text and pins are deleted, from the very beginning. Your settings are kept, and recording goes on. This can't be undone.",
    button: "Delete everything",
    done: "Everything was deleted.",
  },
};

export function DeleteHistory({ api }: { api: ApiClient }) {
  const [choice, setChoice] = useState<Choice | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const ask = (next: Choice): void => {
    setDone(null);
    setChoice(next);
  };
  return (
    <div className="border-t border-border pt-5">
      <div className="flex gap-3">
        <Button tone="danger" onClick={() => ask("hour")}>
          Delete the last hour
        </Button>
        <Button onClick={() => ask("everything")}>Delete everything…</Button>
      </div>
      <p role="status" className="mt-3 text-body text-ink-secondary empty:hidden">
        {done}
      </p>
      {choice !== null && (
        <ConfirmDeletion
          choice={choice}
          run={async () => {
            const deletion: HistoryDeletion =
              choice === "hour" ? { kind: "recent", ms: HOUR_MS } : { kind: "everything" };
            await api.deleteHistory(deletion);
            setDone(CHOICE[choice].done);
            setChoice(null);
          }}
          onClose={() => setChoice(null)}
        />
      )}
    </div>
  );
}

function ConfirmDeletion({
  choice,
  run,
  onClose,
}: {
  choice: Choice;
  run: () => Promise<void>;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { title, text, button } = CHOICE[choice];
  const confirmed = choice === "hour" || typed === CONFIRMATION;

  const submit = (): void => {
    setBusy(true);
    setError(null);
    run().catch((cause: unknown) => {
      setError(String(cause));
      setBusy(false);
    });
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <p className="text-ink-secondary">{text}</p>
      {choice === "everything" && (
        <label className="mt-4 block">
          <span className="font-semibold">Type {CONFIRMATION} to confirm</span>
          <input
            type="text"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="mt-2 w-full rounded-control border border-border px-4 py-2.5 outline-none focus:border-danger-ink"
          />
        </label>
      )}
      {error !== null && (
        <p role="alert" className="mt-4 text-danger-ink">
          Could not delete: {error}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-3">
        <Button onClick={onClose}>Cancel</Button>
        <Button tone="danger" disabled={!confirmed || busy} onClick={submit}>
          {busy ? "Deleting…" : button}
        </Button>
      </div>
    </Dialog>
  );
}
