import type { LibraryThread } from "@quixi/core/contracts";

export interface ThreadGroup { label: string; items: LibraryThread[] }

/** Split one library page into labelled runs for the sidebar. The page is
 * already ordered pinned-first then by activity, so consecutive items share a
 * label and a new group starts only when the label changes. */
export function groupThreads(items: readonly LibraryThread[], now: number): ThreadGroup[] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const today = start.getTime(), day = 86_400_000;
  const label = (thread: LibraryThread) =>
    thread.pinned ? "Pinned"
      : thread.activityAt >= today ? "Today"
        : thread.activityAt >= today - day ? "Yesterday"
          : thread.activityAt >= today - 7 * day ? "Previous 7 days"
            : thread.activityAt >= today - 30 * day ? "Previous 30 days"
              : "Older";
  const groups: ThreadGroup[] = [];
  for (const item of items) {
    const name = label(item), last = groups.at(-1);
    if (last && last.label === name) last.items.push(item);
    else groups.push({ label: name, items: [item] });
  }
  return groups;
}
