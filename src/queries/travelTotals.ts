// Pulse-only: running totals (#83). For the kinds that travel (runs, walks, rides), this week's and this month's
// distance, time and count, beside the whole week and month before. Shown on Activities when one of them is picked.
import { isoWeek, periodBounds, previousPeriod } from "@/core/algorithms/reports";
import { activityKind, distanceOf, type ExerciseRow } from "./common";

export const TRAVEL_KINDS = ["run", "walk", "ride"] as const;
export type TravelKind = (typeof TRAVEL_KINDS)[number];
export type Totals = { km: number; minutes: number; count: number };
export type TravelTotals = { week: Totals; lastWeek: Totals; month: Totals; lastMonth: Totals };

const inPeriod = (exs: readonly ExerciseRow[], period: string): Totals => {
  const { start, end } = periodBounds(period);
  const t: Totals = { km: 0, minutes: 0, count: 0 };
  for (const e of exs) {
    if (e.day < start || e.day > end) continue;
    t.km += distanceOf(e).distanceKm ?? 0;
    t.minutes += (e.endTs - e.startTs) / 60;
    t.count++;
  }
  return t;
};

/** Totals per travel kind with any session in this month or the one before; others are left out. */
export function travelTotals(all: readonly ExerciseRow[], today: string): Partial<Record<TravelKind, TravelTotals>> {
  const week = isoWeek(today);
  const month = today.slice(0, 7);
  const out: Partial<Record<TravelKind, TravelTotals>> = {};
  for (const kind of TRAVEL_KINDS) {
    const exs = all.filter((e) => activityKind(e.type) === kind && e.day <= today);
    const t = { week: inPeriod(exs, week), lastWeek: inPeriod(exs, previousPeriod(week)), month: inPeriod(exs, month), lastMonth: inPeriod(exs, previousPeriod(month)) };
    if (t.month.count || t.lastMonth.count || t.week.count || t.lastWeek.count) out[kind] = t;
  }
  return out;
}
