import type { StatusResponse } from "@timefold/contracts";
import { useState } from "react";
import type { ApiClient } from "./create-api-client";
import { formatClock, formatShortDate, localDayKey } from "./local-time";
import { PauseMenu } from "./PauseMenu";
import type { PollState } from "./use-polling";

type Tone = "success" | "danger" | "neutral";

const BOX: Record<Tone, string> = {
  success: "border-success-border bg-success-soft",
  danger: "border-danger-border bg-danger-soft",
  neutral: "border-border bg-page",
};
const HEADING: Record<Tone, string> = {
  success: "text-success-ink",
  danger: "text-danger-ink",
  neutral: "text-ink-secondary",
};
const DOT: Record<Tone, string> = {
  success: "bg-success-ink",
  danger: "bg-danger-ink",
  neutral: "bg-ink-muted",
};

interface Description {
  tone: Tone;
  heading: string;
  lines: string[];
  /** What can be done about it here. */
  action: "pause" | "resume" | null;
}

interface RecordingCardProps {
  api: ApiClient;
  state: PollState<StatusResponse>;
  now: number;
  /** The status changed, so it should be asked again. */
  onChanged: () => void;
}

/**
 * Answers "is it recording?", and pauses. Without it, a dead capture process and
 * an idle machine look identical: both produce no new rows.
 */
export function RecordingCard({ api, state, now, onChanged }: RecordingCardProps) {
  const [error, setError] = useState<string | null>(null);
  const { tone, heading, lines, action } = describe(state, now);

  const run = (change: Promise<unknown>): void => {
    setError(null);
    change.catch((cause: unknown) => setError(String(cause))).finally(onChanged);
  };
  return (
    <div className={`rounded-card border px-5 py-4 ${BOX[tone]}`}>
      <div role="status">
        <p className={`flex items-center gap-2.5 text-[15px] font-bold ${HEADING[tone]}`}>
          <span aria-hidden className={`size-2.5 rounded-full ${DOT[tone]}`} />
          {heading}
        </p>
        {lines.map((line) => (
          <p key={line} className="mt-1.5 text-body text-ink-secondary">
            {line}
          </p>
        ))}
      </div>
      {action === "pause" && <PauseMenu onPause={(ms) => run(api.pause(ms))} />}
      {action === "resume" && (
        <button
          type="button"
          onClick={() => run(api.resume())}
          className="mt-3 w-full rounded-control border border-border bg-surface px-3 py-2 text-body font-bold text-ink hover:bg-page focus-visible:outline-2 focus-visible:outline-accent"
        >
          Resume now
        </button>
      )}
      {error !== null && (
        <p role="alert" className="mt-2 text-meta text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}

/** "15:30", with the date if it isn't today. */
function timeOn(epochMs: number, now: number): string {
  return localDayKey(epochMs) === localDayKey(now)
    ? formatClock(epochMs)
    : `${formatShortDate(epochMs)}, ${formatClock(epochMs)}`;
}

function describe(state: PollState<StatusResponse>, now: number): Description {
  if (state.status === "loading") {
    return { tone: "neutral", heading: "Connecting…", lines: [], action: null };
  }
  if (state.status === "error") {
    const lines = [state.error.message];
    return { tone: "danger", heading: "Core unreachable", lines, action: null };
  }

  const { captureRunning, captureSince, restartCount, textReadingEnabled, pause, settingsError } =
    state.data;
  if (settingsError !== null) {
    const lines = ["Your settings can't be read. See Settings."];
    return { tone: "danger", heading: "Not recording", lines, action: null };
  }
  if (pause !== null) {
    const heading = pause.until === null ? "Paused" : `Paused until ${timeOn(pause.until, now)}`;
    const lines = [pause.until === null ? "Until you resume" : "Nothing is recorded"];
    return { tone: "neutral", heading, lines, action: "resume" };
  }
  const lines = [
    captureSince === null ? null : `Capturing quietly since ${timeOn(captureSince, now)}`,
    // Both easy to miss, so always said.
    textReadingEnabled ? null : "Not reading text",
    restartCount > 0 ? `Restarted ${String(restartCount)}×` : null,
  ].filter((line) => line !== null);
  return captureRunning
    ? { tone: "success", heading: "Recording", lines, action: "pause" }
    : { tone: "danger", heading: "Capture stopped", lines: [], action: null };
}
