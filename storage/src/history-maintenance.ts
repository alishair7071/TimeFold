import Database from "better-sqlite3";
import { PAUSE_TYPES, RUNNING_SESSION_SQL } from "./session-queries.js";

/*
 * Deleting history. Runs on its own connection, in its own thread (core's
 * maintenance worker), because deleting a lot takes a while and core must go on
 * answering the UI and storing events meanwhile.
 *
 * Every step is a small transaction, with `betweenSteps` called after each one:
 * the worker uses it to let core's own writes go first, and to stop. It is told
 * whether stopping is fine: pruning and merging can go on next time, but what you
 * asked to delete is deleted before anything stops.
 *
 * TWO RULES, so that deleting never changes the sessions that are left:
 * - What is deleted is covered by a history gap (see session-queries.ts), or the
 *   session before it would stretch over the hole. Nothing comes before the very
 *   beginning, so deleting from there needs no gap.
 * - The latest event of each pause type in a deleted range stays. It names no
 *   app and no title, and without it a lock screen after the range, for example,
 *   could turn into activity.
 *
 * THE SEARCH INDEX keeps the words of deleted text until it is merged, and the
 * file doesn't shrink before that either: deleting half of a 282 MB database left
 * 255 MB, and 147 MB after merging. Merging rewrites the whole index, so it
 * happens right after you delete something yourself, but after automatic pruning
 * only once a twentieth of the text has gone. FTS5's own secure-delete option is
 * not an answer: 9 minutes for 5,000 texts.
 */

/** Deleting one text updates thousands of index entries; a batch takes about 50 ms. */
const TEXTS_PER_STEP = 25;
const EVENTS_PER_STEP = 1_000;
/** A merge step is at most about 60 ms at this size; see docs/adr/0011. */
const MERGE_PAGES = 8;
const VACUUM_PAGES = 100;
const MERGE_AT_SHARE = 1 / 20;
/** In place of a count: something you deleted yourself is still in the index. */
const MERGE_WHATEVER_THE_SHARE = 1e15;
/** Once over the limit, delete down to this share of it, or every hour would prune. */
const LIMIT_TARGET = 0.9;

/** An event that says something about what you did, as opposed to a pause. */
const CONTENT_TYPES = "'focus', 'title_change'";

export interface PruneOptions {
  /** Texts older than this go, unless pinned. */
  textBefore: number;
  /** Everything older than this goes, unless pinned. */
  activityBefore: number;
  limitBytes: number;
}

export interface PruneResult {
  texts: number;
  events: number;
}

export interface Breakdown {
  textBytes: number;
  activityBytes: number;
}

interface Range {
  from: number;
  to: number;
}

export class HistoryMaintenance {
  readonly #db: Database.Database;
  readonly #betweenSteps: (mayStop: boolean) => void;
  #mayStop = true;
  /** So far. Totals before and after would include what core stored meanwhile. */
  readonly #deleted: PruneResult = { texts: 0, events: 0 };

  constructor(dbPath: string, betweenSteps: (mayStop: boolean) => void = () => undefined) {
    this.#betweenSteps = betweenSteps;
    this.#db = new Database(dbPath, { fileMustExist: true });
    // Core's transactions take milliseconds. This thread has nothing else to do,
    // so here waiting is right.
    this.#db.pragma("busy_timeout = 30000");
    this.#db.pragma("synchronous = NORMAL");
    this.#db.pragma("foreign_keys = ON");
    this.#db.pragma("secure_delete = ON");
  }

  /** Applies the retention settings and the storage limit. */
  prune({ textBefore, activityBefore, limitBytes }: PruneOptions): PruneResult {
    const before = { ...this.#deleted };
    this.#deleteTextsBefore(textBefore);
    this.#deleteActivityBefore(activityBefore);
    this.#mergeIfWorthIt();
    this.#shrink();
    this.#enforceLimit(limitBytes);
    const { texts, events } = this.#deleted;
    return { texts: texts - before.texts, events: events - before.events };
  }

  /**
   * Deletes everything in [from, to), pinned or not. `onHidden` is called as soon
   * as none of it counts any more, which is long before all of it is gone.
   */
  deleteRange({ from, to }: Range, onHidden: () => void): void {
    this.#withoutStopping(() => {
      this.#erase({ from, to }, onHidden);
    });
    this.#merge();
    this.#shrink();
  }

  deleteEverything(onHidden: () => void): void {
    // With the triggers, every row would be taken out of the index by itself.
    // Emptying the index at once takes a second where that would take minutes.
    const triggers = this.#db
      .prepare<[], { name: string; sql: string }>(
        "SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND name IN ('text_snapshots_unindexed', 'event_titles_unindexed')",
      )
      .all();
    this.#withoutStopping(() => {
      this.#step(() => {
        for (const { name } of triggers) this.#db.exec(`DROP TRIGGER ${name}`);
        this.#db.exec(`
          DELETE FROM text_snapshots;
          DELETE FROM events;
          DELETE FROM pins;
          DELETE FROM runs WHERE stopped_at IS NOT NULL;
          INSERT INTO search_index (search_index) VALUES ('delete-all');`);
        for (const { sql } of triggers) this.#db.exec(sql);
      });
    });
    onHidden();
    this.#merge();
    this.#shrink();
  }

  /** Takes an app's name, titles and text out of history. Its time stays. */
  makePrivate(exe: string, onHidden: () => void): void {
    const spellings = this.#db
      .prepare<[], { app: string }>("SELECT DISTINCT app FROM events WHERE app IS NOT NULL")
      .all()
      .map(({ app }) => app)
      .filter((app) => app.toLowerCase() === exe.toLowerCase());
    const texts = this.#db.prepare<[string, number]>(
      "DELETE FROM text_snapshots WHERE id IN (SELECT id FROM text_snapshots WHERE app = ? LIMIT ?)",
    );
    const titles = this.#db.prepare<[string, number]>(
      "DELETE FROM events WHERE id IN (SELECT id FROM events WHERE app = ? AND type = 'title_change' LIMIT ?)",
    );
    const focuses = this.#db.prepare<[string, number]>(`
      UPDATE events SET pid = NULL, app = NULL, exe_path = NULL, title = NULL, excluded = 1
      WHERE id IN (SELECT id FROM events WHERE app = ? AND type = 'focus' LIMIT ?)`);
    this.#withoutStopping(() => {
      for (const app of spellings) {
        this.#repeat(() => texts.run(app, TEXTS_PER_STEP).changes);
        this.#repeat(() => titles.run(app, EVENTS_PER_STEP).changes);
        this.#repeat(() => focuses.run(app, EVENTS_PER_STEP).changes);
      }
    });
    onHidden();
    this.#merge();
    this.#shrink();
  }

  /** Reads the whole database. */
  measure(): Breakdown {
    const rows = this.#db
      .prepare<[], { name: string; bytes: number }>(
        "SELECT name, SUM(pgsize) AS bytes FROM dbstat WHERE aggregate = TRUE GROUP BY name",
      )
      .all();
    const isText = (name: string): boolean =>
      name.startsWith("text_snapshots") || name.startsWith("search_index");
    const sum = (wanted: boolean): number =>
      rows.reduce((total, { name, bytes }) => total + (isText(name) === wanted ? bytes : 0), 0);
    return { textBytes: sum(true), activityBytes: sum(false) };
  }

  close(): void {
    this.#db.close();
  }

  /** One transaction, taken at once: a later upgrade of a read could fail halfway. */
  #step<T>(work: () => T): T {
    const result = this.#db.transaction(work).immediate();
    this.#betweenSteps(this.#mayStop);
    return result;
  }

  #withoutStopping(work: () => void): void {
    this.#mayStop = false;
    work();
    this.#db
      .prepare<[number]>("UPDATE app_state SET unmerged_chars = ?")
      .run(MERGE_WHATEVER_THE_SHARE);
    this.#mayStop = true;
  }

  #repeat(work: () => number): void {
    while (this.#step(work) > 0);
  }

  #deleteTextsBefore(ts: number): void {
    const oldest = this.#db.prepare<[number, number], { id: number; chars: number }>(`
      SELECT id, char_count AS chars FROM text_snapshots AS t
      WHERE ts < ? AND NOT EXISTS (SELECT 1 FROM pins WHERE t.ts >= from_ts AND t.ts < to_ts)
      ORDER BY ts LIMIT ?`);
    this.#repeat(() => this.#deleteTexts(oldest.all(ts, TEXTS_PER_STEP)));
  }

  /** Inside a step. */
  #deleteTexts(rows: readonly { id: number; chars: number }[]): number {
    const remove = this.#db.prepare<[number]>("DELETE FROM text_snapshots WHERE id = ?");
    let chars = 0;
    for (const row of rows) {
      remove.run(row.id);
      chars += row.chars;
    }
    if (rows.length > 0) {
      this.#db
        .prepare<[number]>("UPDATE app_state SET unmerged_chars = unmerged_chars + ?")
        .run(chars);
    }
    this.#deleted.texts += rows.length;
    return rows.length;
  }

  #deleteActivityBefore(ts: number): void {
    const pins = this.#db
      .prepare<[number], Range>(
        'SELECT from_ts AS "from", to_ts AS "to" FROM pins WHERE from_ts < ? ORDER BY from_ts',
      )
      .all(ts);
    let from: number | null = null;
    for (const pin of pins) {
      const to = this.#beforeRunningSession(Math.max(pin.from, from ?? 0));
      this.#eraseIfNeeded({ from, to });
      from = Math.max(from ?? 0, pin.to);
    }
    this.#eraseIfNeeded({ from, to: this.#beforeRunningSession(ts) });
  }

  /** A session running at `ts` is kept whole rather than losing its focus event. */
  #beforeRunningSession(ts: number): number {
    const running = this.#db
      .prepare<[{ from: number; to: number; asOf: number }], { started_at: number }>(
        RUNNING_SESSION_SQL,
      )
      .get({ from: ts, to: ts + 1, asOf: Date.now() });
    return running?.started_at ?? ts;
  }

  /** `from: null` is the beginning of history. */
  #eraseIfNeeded({ from, to }: { from: number | null; to: number }): void {
    if (from !== null && to <= from) return;
    const content = this.#db
      .prepare<[number, number], { one: 1 }>(
        `SELECT 1 AS one FROM events WHERE type IN (${CONTENT_TYPES}) AND ts >= ? AND ts < ? LIMIT 1`,
      )
      .get(from ?? 0, to);
    if (content !== undefined) this.#erase({ from, to }, () => undefined);
  }

  #erase({ from, to }: { from: number | null; to: number }, onHidden: () => void): void {
    const lo = from ?? 0;
    // Only rows that exist now: the gap's own events lie in the range as well.
    const last = this.#step(() => {
      const { id } = this.#db
        .prepare<[], { id: number }>("SELECT COALESCE(MAX(id), 0) AS id FROM events")
        .get() ?? { id: 0 };
      if (from !== null) {
        const insert = this.#db.prepare<[string, number]>(
          "INSERT INTO events (type, ts) VALUES (?, ?)",
        );
        insert.run("history_gap_start", from);
        // One millisecond early: a focus event at exactly `to` has a smaller id
        // than this one, and would fall inside the gap.
        insert.run("history_gap_end", Math.max(from, to - 1));
      }
      return id;
    });
    onHidden();

    const texts = this.#db.prepare<[number, number, number], { id: number; chars: number }>(
      "SELECT id, char_count AS chars FROM text_snapshots WHERE ts >= ? AND ts < ? ORDER BY ts LIMIT ?",
    );
    this.#repeat(() => this.#deleteTexts(texts.all(lo, to, TEXTS_PER_STEP)));

    const latest = this.#db.prepare<[string, number, number, number], { id: number }>(`
      SELECT id FROM events WHERE type = ? AND ts >= ? AND ts < ? AND id <= ?
      ORDER BY ts DESC, id DESC LIMIT 1`);
    const kept = PAUSE_TYPES.filter((type) => !type.startsWith("history_gap"))
      .map((type) => latest.get(type, lo, to, last)?.id)
      .filter((id) => id !== undefined);
    const events = this.#db.prepare<[number, number, number, number], { id: number }>(`
      SELECT id FROM events
      WHERE ts >= ? AND ts < ? AND id <= ? AND id NOT IN (${kept.join(", ")})
      ORDER BY ts, id LIMIT ?`);
    // A text read after `to` can belong to a focus before it, if no session was
    // running: a moment while you were idle.
    const orphans = this.#db.prepare<[number], { id: number; chars: number }>(
      "SELECT id, char_count AS chars FROM text_snapshots WHERE focus_event_id = ?",
    );
    const remove = this.#db.prepare<[number]>("DELETE FROM events WHERE id = ?");
    this.#repeat(() => {
      const rows = events.all(lo, to, last, EVENTS_PER_STEP);
      for (const { id } of rows) {
        this.#deleteTexts(orphans.all(id));
        remove.run(id);
      }
      this.#deleted.events += rows.length;
      return rows.length;
    });
  }

  #enforceLimit(limitBytes: number): void {
    const target = limitBytes * LIMIT_TARGET;
    if (this.#bytes() <= limitBytes) return;
    for (;;) {
      const excess = this.#bytes() - target;
      if (excess <= 0) return;
      const removed = this.#deleteOldestTexts(excess) || this.#deleteOldestActivity(excess);
      // Everything left is pinned.
      if (removed === 0) return;
      this.#merge();
      this.#shrink();
    }
  }

  /** Roughly `bytes` worth. The caller measures again, so an estimate is enough. */
  #deleteOldestTexts(bytes: number): number {
    const { texts } = this.#counts();
    if (texts === 0) return 0;
    const perText = this.#bytes() / texts;
    let left = Math.max(TEXTS_PER_STEP, Math.ceil(bytes / perText));
    let removed = 0;
    const oldest = this.#db.prepare<[number], { id: number; chars: number }>(`
      SELECT id, char_count AS chars FROM text_snapshots AS t
      WHERE NOT EXISTS (SELECT 1 FROM pins WHERE t.ts >= from_ts AND t.ts < to_ts)
      ORDER BY ts LIMIT ?`);
    while (left > 0) {
      const count = this.#step(() => this.#deleteTexts(oldest.all(Math.min(left, TEXTS_PER_STEP))));
      if (count === 0) break;
      removed += count;
      left -= count;
    }
    return removed;
  }

  #deleteOldestActivity(bytes: number): number {
    const { events } = this.#counts();
    if (events === 0) return 0;
    const count = Math.min(
      events,
      Math.max(EVENTS_PER_STEP, Math.ceil((bytes * events) / this.#bytes())),
    );
    const cutoff = this.#db
      .prepare<[number], { ts: number }>(
        `
        SELECT ts FROM events AS e
        WHERE type IN (${CONTENT_TYPES})
          AND NOT EXISTS (SELECT 1 FROM pins WHERE e.ts >= from_ts AND e.ts < to_ts)
        ORDER BY ts LIMIT 1 OFFSET ?`,
      )
      .get(count);
    const deleted = this.#deleted.events;
    this.#deleteActivityBefore(cutoff?.ts ?? Number.MAX_SAFE_INTEGER);
    return this.#deleted.events - deleted;
  }

  #mergeIfWorthIt(): void {
    const { unmerged, kept } = this.#db
      .prepare<[], { unmerged: number; kept: number }>(
        "SELECT unmerged_chars AS unmerged, (SELECT COALESCE(SUM(char_count), 0) FROM text_snapshots) AS kept FROM app_state",
      )
      .get() ?? { unmerged: 0, kept: 0 };
    if (unmerged > 0 && unmerged >= kept * MERGE_AT_SHARE) this.#merge();
  }

  /** Rewrites the search index without the words of deleted rows. */
  #merge(): void {
    const merge = this.#db.prepare<[number]>(
      "INSERT INTO search_index (search_index, rank) VALUES ('merge', ?)",
    );
    const changes = this.#db.prepare<[], { n: number }>("SELECT total_changes() AS n");
    const step = (pages: number): number =>
      this.#step(() => {
        const before = changes.get()?.n ?? 0;
        merge.run(pages);
        return (changes.get()?.n ?? 0) - before;
      });
    // A negative number marks everything for merging; after that, FTS5 says it is
    // done by changing nothing but the one row of the INSERT itself.
    step(-MERGE_PAGES);
    while (step(MERGE_PAGES) >= 2);
    this.#step(() => this.#db.exec("UPDATE app_state SET unmerged_chars = 0"));
  }

  /** Gives free pages back to the disk. */
  #shrink(): void {
    const free = (): number => Number(this.#db.pragma("freelist_count", { simple: true }));
    let before = free();
    while (before > 0) {
      this.#db.pragma(`incremental_vacuum(${String(VACUUM_PAGES)})`);
      this.#betweenSteps(this.#mayStop);
      const after = free();
      if (after >= before) break;
      before = after;
    }
    // The file itself only gets smaller when the log is folded back into it.
    this.#db.pragma("wal_checkpoint(TRUNCATE)");
  }

  #bytes(): number {
    const [pages, free, size] = ["page_count", "freelist_count", "page_size"].map((name) =>
      Number(this.#db.pragma(name, { simple: true })),
    );
    return ((pages ?? 0) - (free ?? 0)) * (size ?? 0);
  }

  #counts(): { texts: number; events: number } {
    return (
      this.#db
        .prepare<[], { texts: number; events: number }>(
          "SELECT (SELECT COUNT(*) FROM text_snapshots) AS texts, (SELECT COUNT(*) FROM events) AS events",
        )
        .get() ?? { texts: 0, events: 0 }
    );
  }
}
