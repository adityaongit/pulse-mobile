// The detected-activity page's pure half: its link, and the edited start and length as a window.
import type { DetectedItem } from "@/queries/types";
import { fromWall, wall } from "@/lib/time";
import { num } from "@/screens/log/form";
import type { WorkoutType } from "@/live/workout";

export type Detected = Pick<DetectedItem, "kind" | "start" | "end" | "avgHr">;

export const detectedHref = (d: Detected) => `/detected?kind=${d.kind}&start=${d.start}&end=${d.end}&hr=${d.avgHr}`;

/** The link's detection, or null when a value is missing or wrong. */
export function parseDetected(q: { kind?: string; start?: string; end?: string; hr?: string }): Detected | null {
  const [start, end, avgHr] = [Number(q.start), Number(q.end), Number(q.hr)];
  if (q.kind !== "walk" && q.kind !== "run" && q.kind !== "cardio") return null;
  return start > 0 && end > start && avgHr > 0 ? { kind: q.kind, start, end, avgHr } : null;
}

export const typeOfDetected = (kind: Detected["kind"]): WorkoutType => (kind === "cardio" ? "other" : kind);

/** The fields as the page opens: the start to the minute, the length in whole minutes. */
export function detectedForm(d: Detected, tz: string) {
  const w = wall(d.start / 1000, tz);
  return { at: `${w.day}T${w.time.slice(0, 5)}`, minutes: String(Math.max(1, Math.round((d.end - d.start) / 60_000))) };
}

/** The window to save, in ms: a field left alone keeps the detected time to the second. */
export function editedWindow(d: Detected, form: { at: string; minutes: string }, tz: string, now: number): { start: number; end: number } | "duration" | "future" {
  const was = detectedForm(d, tz);
  const length = form.minutes === was.minutes ? d.end - d.start : (num(form.minutes) ?? NaN) * 60_000;
  if (!(length >= 60_000 && length <= 24 * 3_600_000)) return "duration";
  const start = form.at === was.at ? d.start : fromWall(form.at, tz) * 1000;
  return start + length > now ? "future" : { start, end: start + length };
}
