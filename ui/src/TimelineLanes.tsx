import { appKey, type AppRef } from "@timefold/contracts";
import { memo, type MouseEvent } from "react";
import { identifyApp, type AppTone } from "./app-identity";
import { AppTile } from "./components/AppTile";
import { formatDuration } from "./format-duration";
import { formatClock, type TimeRange } from "./local-time";
import { blockNear, percentOf, type Block, type Lane } from "./timeline-layout";

/** Hours per ruler label: 25 of them would touch. */
const LABEL_EVERY = 2;
/** Blocks at least this wide have room for a label. */
const LABEL_PERCENT = 7;

const BLOCK: Record<AppTone, string> = {
  vscode: "bg-app-vscode-soft border-app-vscode/30 text-app-vscode-ink",
  chrome: "bg-app-chrome-soft border-app-chrome/30 text-app-chrome-ink",
  slack: "bg-app-slack-soft border-app-slack/30 text-app-slack-ink",
  word: "bg-app-word-soft border-app-word/30 text-app-word-ink",
  other: "bg-app-other-soft border-app-other/30 text-app-other-ink",
};

/** Blocks too narrow for a label: a plain fill, since a border would be all you see. */
const SLIVER: Record<AppTone, string> = {
  vscode: "fill-app-vscode stroke-app-vscode",
  chrome: "fill-app-chrome stroke-app-chrome",
  slack: "fill-app-slack stroke-app-slack",
  word: "fill-app-word stroke-app-word",
  other: "fill-app-other stroke-app-other",
};
/** How far from a 2 px block a click still counts as hitting it. */
const CLICK_SLACK_PX = 4;

interface TimelineLanesProps {
  lanes: Lane[];
  range: TimeRange;
  hours: readonly number[];
  onSelect: (ts: number, app: AppRef) => void;
}

/**
 * The hour ruler and one lane per app. Memoised: a busy day has thousands of
 * blocks, and dragging the playhead must not touch any of them.
 */
export const TimelineLanes = memo(function TimelineLanes({
  lanes,
  range,
  hours,
  onSelect,
}: TimelineLanesProps) {
  return (
    <div>
      <div className="relative ml-[180px] h-8" aria-hidden>
        {hours.map(
          (hour, index) =>
            index % LABEL_EVERY === 0 && (
              <span
                key={hour}
                className="absolute top-1 -translate-x-1/2 text-meta whitespace-nowrap text-ink-muted tabular-nums"
                style={{ left: `${String(percentOf(range, hour))}%` }}
              >
                {hour === range.to ? "24:00" : formatClock(hour)}
              </span>
            ),
        )}
      </div>
      <div className="flex flex-col gap-2.5">
        {lanes.map((lane) => (
          <LaneRow
            key={lane.app === null ? "other-lane" : appKey(lane.app)}
            lane={lane}
            range={range}
            onSelect={onSelect}
          />
        ))}
      </div>
    </div>
  );
});

function LaneRow({
  lane,
  range,
  onSelect,
}: {
  lane: Lane;
  range: TimeRange;
  onSelect: (ts: number, app: AppRef) => void;
}) {
  const app = lane.app === null ? null : identifyApp(lane.app);
  const isLabelled = ({ start, end }: Block): boolean =>
    percentOf(range, end) - percentOf(range, start) >= LABEL_PERCENT;

  // The moment clicked, if a block is there or very nearly: 2 px blocks are
  // drawn wider than they really are. Handles every block in the lane.
  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    const track = event.currentTarget.getBoundingClientRect();
    const msPerPx = (range.to - range.from) / track.width;
    const ts = Math.round(range.from + (event.clientX - track.left) * msPerPx);
    const hit = blockNear(lane.blocks, ts, CLICK_SLACK_PX * msPerPx);
    if (hit !== null) onSelect(Math.min(Math.max(ts, hit.start), hit.end - 1), hit.app);
  };

  return (
    <div className="flex items-center">
      <p className="flex w-[180px] shrink-0 items-center gap-3 pr-4 text-body font-medium">
        {lane.app === null ? (
          // Several apps, so no single logo.
          <span aria-hidden className="grid size-6 shrink-0 place-items-center">
            <span className="size-2 rounded-[3px] bg-app-other" />
          </span>
        ) : (
          <AppTile app={lane.app} size="sm" />
        )}
        <span className="truncate">{app?.name ?? "Other"}</span>
      </p>
      {/* Mouse only: with the keyboard, the arrow keys step through sessions and
          the sessions list below is reachable by Tab. */}
      <div
        onClick={onClick}
        className="relative h-[30px] flex-1 cursor-pointer overflow-hidden rounded-[8px] bg-page"
      >
        <Slivers blocks={lane.blocks.filter((block) => !isLabelled(block))} range={range} />
        {lane.blocks.filter(isLabelled).map((block) => (
          <LabelledBlock key={block.start} block={block} range={range} />
        ))}
      </div>
    </div>
  );
}

/**
 * All the narrow blocks of a lane as one shape per colour. A busy day has
 * thousands, and an element for each made that day slow to appear. The 2 px
 * stroke does not scale with the drawing, so it is also the minimum width.
 */
function Slivers({ blocks, range }: { blocks: Block[]; range: TimeRange }) {
  const paths = new Map<AppTone, string>();
  for (const { app, start, end } of blocks) {
    const { tone } = identifyApp(app);
    const left = percentOf(range, start).toFixed(3);
    const right = percentOf(range, end).toFixed(3);
    paths.set(tone, `${paths.get(tone) ?? ""}M${left} 0H${right}V1H${left}Z`);
  }
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 1"
      preserveAspectRatio="none"
      className="absolute inset-0 size-full opacity-60"
    >
      {[...paths].map(([tone, d]) => (
        <path
          key={tone}
          d={d}
          className={SLIVER[tone]}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

function LabelledBlock({ block, range }: { block: Block; range: TimeRange }) {
  const app = identifyApp(block.app);
  const left = percentOf(range, block.start);
  const width = percentOf(range, block.end) - left;
  return (
    <div
      title={`${app.name}, ${formatClock(block.start)} – ${formatClock(block.end)}, ${formatDuration(block.end - block.start)}`}
      className={`absolute inset-y-0 truncate rounded-[6px] border px-2 text-meta leading-[28px] font-semibold hover:brightness-95 ${BLOCK[app.tone]}`}
      style={{ left: `${String(left)}%`, width: `${String(width)}%` }}
    >
      {app.name}
    </div>
  );
}
