import { appKey, type AppRef, type Session } from "@timefold/contracts";
import type { TimeRange } from "./local-time";

/*
 * Turns a day's sessions into what the Timeline draws. Display only: nothing
 * here changes the sessions, and the playhead and the sessions list always
 * work from the unmerged ones.
 */

export const TOP_LANES = 6;
/** Same-app blocks closer than this, with only other apps between, are drawn as one. */
export const MERGE_GAP_MS = 30_000;

export interface Block {
  app: AppRef;
  start: number;
  end: number;
  /** How many sessions this block stands for. */
  sessionCount: number;
}

export interface Lane {
  /** Null for the "Other" lane, which holds several apps. */
  app: AppRef | null;
  blocks: Block[];
}

/**
 * Merges same-app blocks separated by under 30 s of other apps, so a glance at
 * another window doesn't chop a block in two. A gap containing a pause (idle,
 * lock, sleep, capture stopped) is never bridged: that time was not active.
 * Core says which sessions follow each other without one; times alone can't,
 * because visits too short to be sessions leave gaps that are not pauses.
 *
 * `sessions` must be oldest first. The result is ordered by start.
 */
export function mergeBlocks(sessions: readonly Session[]): Block[] {
  const blocks: Block[] = [];
  const latest = new Map<string, { block: Block; stretch: number }>();
  // Any pause starts a new stretch, so within one a gap holds only other apps.
  let stretch = 0;

  for (const { app, excluded, start, end, followsPrevious } of sessions) {
    if (!followsPrevious) stretch += 1;

    const key = appKey({ app, excluded });
    const last = latest.get(key);
    if (last?.stretch === stretch && start - last.block.end < MERGE_GAP_MS) {
      last.block.end = end;
      last.block.sessionCount += 1;
    } else {
      const block: Block = { app: { app, excluded }, start, end, sessionCount: 1 };
      blocks.push(block);
      latest.set(key, { block, stretch });
    }
  }
  return blocks;
}

/**
 * One lane for each of the day's top apps by active time (ties by name), and an
 * "Other" lane if there are more apps. Apps in "Other" still merge only with
 * themselves.
 */
export function layoutLanes(sessions: readonly Session[]): Lane[] {
  const totals = new Map<string, { app: AppRef; ms: number }>();
  for (const { app, excluded, durationMs } of sessions) {
    const total = totals.get(appKey({ app, excluded }));
    if (total === undefined) {
      totals.set(appKey({ app, excluded }), { app: { app, excluded }, ms: durationMs });
    } else {
      total.ms += durationMs;
    }
  }
  const ranked = [...totals].sort(([a, x], [b, y]) => y.ms - x.ms || a.localeCompare(b));

  const lanes = new Map<string, Lane>();
  for (const [key, { app }] of ranked.slice(0, TOP_LANES)) lanes.set(key, { app, blocks: [] });
  const other: Lane = { app: null, blocks: [] };
  for (const block of mergeBlocks(sessions)) {
    (lanes.get(appKey(block.app)) ?? other).blocks.push(block);
  }

  return other.blocks.length === 0 ? [...lanes.values()] : [...lanes.values(), other];
}

/** Index of the session covering `ts`, or -1. `sessions` must be oldest first. */
export function indexAt(sessions: readonly Session[], ts: number): number {
  const index = lastStartingAtOrBefore(sessions, ts);
  const session = sessions[index];
  return session !== undefined && ts < session.end ? index : -1;
}

/** Index of the newest session starting at or before `ts`, or -1. */
export function lastStartingAtOrBefore(sessions: readonly Session[], ts: number): number {
  let low = 0;
  let high = sessions.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((sessions[middle]?.start ?? Infinity) <= ts) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/**
 * The moment nearest `ts` at which `app` was in front. A merged block covers
 * short visits to other apps; clicking one there should still select the app
 * whose block it is. `sessions` must be oldest first.
 */
export function momentOfApp(sessions: readonly Session[], app: AppRef, ts: number): number | null {
  const key = appKey(app);
  const index = lastStartingAtOrBefore(sessions, ts);
  let best: number | null = null;
  const consider = (session: Session | undefined): void => {
    if (session === undefined) return;
    const moment = Math.min(Math.max(ts, session.start), session.end - 1);
    if (best === null || Math.abs(moment - ts) < Math.abs(best - ts)) best = moment;
  };
  consider(sessions.slice(0, index + 1).findLast((session) => appKey(session) === key));
  consider(sessions.slice(index + 1).find((session) => appKey(session) === key));
  return best;
}

/** The block at `ts`, or the closest one within `slack` ms of it; null if none. */
export function blockNear(blocks: readonly Block[], ts: number, slack: number): Block | null {
  let best: { block: Block; distance: number } | null = null;
  for (const block of blocks) {
    const distance = Math.max(block.start - ts, ts - (block.end - 1), 0);
    if (distance <= slack && distance < (best?.distance ?? Infinity)) best = { block, distance };
  }
  return best?.block ?? null;
}

/** Where `ts` falls in the range, 0 to 100. */
export function percentOf(range: TimeRange, ts: number): number {
  return ((ts - range.from) / (range.to - range.from)) * 100;
}
