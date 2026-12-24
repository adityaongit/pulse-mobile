// Detected activities the person dismissed (#164). Detection runs again on every rescore, so a dismissal is kept as its
// own row: a logged entry of Pulse's (type DISMISSED, `data` the window in unix seconds), which the backup already
// carries. It hides every detected window it overlaps, because a rescore can move a window's ends a little. The Journal
// and the Log never show these rows.
import type { DetectedActivity, Window } from "@/core/algorithms/autoWorkout";
import type { LoggedEntryRow } from "@/data/store";
import { localDay } from "@/lib/time";

export const DISMISSED = "detected-dismissed";

/** The row that hides `w` for good. */
export const dismissalRow = (w: Window, tz: string, now: number): LoggedEntryRow => ({
  id: `${DISMISSED}-${w.start}`,
  type: DISMISSED,
  ts: w.start,
  day: localDay(w.start, tz),
  data: { start: w.start, end: w.end },
  createdAt: now,
  source: "pulse",
});

export function dismissedWindows(rows: readonly LoggedEntryRow[]): Window[] {
  return rows.flatMap((r) => {
    if (r.type !== DISMISSED) return [];
    const { start, end } = (r.data ?? {}) as Partial<Window>;
    return typeof start === "number" && typeof end === "number" ? [{ start, end }] : [];
  });
}

export const touches = (a: Window, b: Window) => a.start <= b.end && b.start <= a.end;

export const withoutDismissed = (detected: DetectedActivity[], dismissed: readonly Window[]) =>
  dismissed.length ? detected.filter((d) => !dismissed.some((w) => touches(d, w))) : detected;
