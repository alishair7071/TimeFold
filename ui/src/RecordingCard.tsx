import type { StatusResponse } from "@timefold/contracts";
import { formatTime } from "./format-timestamp";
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
}

/**
 * Answers "is it recording?". Without it, a dead capture process and an idle
 * machine look identical: both produce no new rows.
 */
export function RecordingCard({ state }: { state: PollState<StatusResponse> }) {
  const { tone, heading, lines } = describe(state);
  return (
    <div role="status" className={`rounded-card border px-5 py-4 ${BOX[tone]}`}>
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
  );
}

function describe(state: PollState<StatusResponse>): Description {
  if (state.status === "loading") return { tone: "neutral", heading: "Connecting…", lines: [] };
  if (state.status === "error") {
    return { tone: "danger", heading: "Core unreachable", lines: [state.error.message] };
  }

  const { captureRunning, capturePid, restartCount, lastEventAt } = state.data;
  const lastSwitch =
    lastEventAt === null ? "No switch seen yet" : `Last switch ${formatTime(lastEventAt)}`;
  const details = [
    captureRunning && capturePid !== null ? `pid ${String(capturePid)}` : null,
    restartCount > 0 ? `restarted ${String(restartCount)}×` : null,
  ].filter((part) => part !== null);
  const lines = details.length > 0 ? [lastSwitch, details.join(" · ")] : [lastSwitch];

  return captureRunning
    ? { tone: "success", heading: "Recording", lines }
    : { tone: "danger", heading: "Capture stopped", lines };
}
