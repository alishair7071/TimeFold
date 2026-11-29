import type { Session } from "@timefold/contracts";
import { useEffect, useRef, useState } from "react";
import { SessionRow } from "./SessionRow";

const ROW_HEIGHT = 78;
const LIST_HEIGHT = 546;
/** Rows drawn above and below what is visible, so fast scrolling shows no gaps. */
const OVERSCAN = 4;

interface SessionListProps {
  /** Newest first, as shown. */
  sessions: Session[];
  selectedId: number | null;
  onSelect: (session: Session) => void;
}

/**
 * Every session of the day, unmerged. Only the rows in view exist in the page:
 * a very busy day has over ten thousand.
 */
export function SessionList({ sessions, selectedId, onSelect }: SessionListProps) {
  const [scrollTop, setScrollTop] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const selectedIndex =
    selectedId === null ? -1 : sessions.findIndex(({ id }) => id === selectedId);

  // Keep the session under the playhead in view.
  useEffect(() => {
    const box = viewport.current;
    if (box === null || selectedIndex < 0) return;
    const top = selectedIndex * ROW_HEIGHT;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (top + ROW_HEIGHT > box.scrollTop + box.clientHeight) {
      box.scrollTop = top + ROW_HEIGHT - box.clientHeight;
    }
  }, [selectedIndex]);

  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const last = Math.ceil((scrollTop + LIST_HEIGHT) / ROW_HEIGHT) + OVERSCAN;

  return (
    <div
      ref={viewport}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      className="overflow-y-auto"
      style={{ maxHeight: LIST_HEIGHT }}
    >
      <ol className="relative" style={{ height: sessions.length * ROW_HEIGHT }}>
        {sessions.slice(first, last).map((session, offset) => (
          <li
            key={session.id}
            className="absolute inset-x-0"
            aria-setsize={sessions.length}
            aria-posinset={first + offset + 1}
            style={{ top: (first + offset) * ROW_HEIGHT, height: ROW_HEIGHT }}
          >
            <button
              type="button"
              aria-current={session.id === selectedId ? "true" : undefined}
              onClick={() => onSelect(session)}
              className={`block w-full cursor-pointer rounded-control border text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${
                session.id === selectedId
                  ? "border-accent/25 bg-accent-soft/60"
                  : "border-transparent hover:bg-page"
              }`}
            >
              <SessionRow session={session} selected={session.id === selectedId} />
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
