// Blood pressure (Health › Blood pressure, `/health/blood-pressure`): the watch's signal, then from a cuff the latest home
// week by the guideline protocol, morning against evening over 30 days, 13 weeks of weekly means and what moves the
// morning reading, and the Google Health app's monthly trend as typed in. Pulse-only; docs/algorithms/home-bp.md and
// watch-signals.md.
import type { BpGuideline } from "@/core/scoring/bloodPressure";
import { homeCategory, homeWeek, meanOf, sessionOf, weeklyMeans, type BpMean, type HomeCategory, type HomeReading, type HomeWeek } from "@/core/algorithms/homeBp";
import type { BloodPressureReading } from "@/data/types";
import { addDays, wall } from "@/lib/time";
import { loadDays } from "./common";
import type { QueryCtx } from "./ctx";
import { driversOf, factorDays, type DriverRow } from "./drivers";
import { getTrends, type TrendRow } from "./metabolic";
import { signalsFrom, watchSignal, type WatchSignalVM } from "./watchSignals";

export type HomeBpVM = {
  /** From the watch, with or without a cuff. */
  signal: WatchSignalVM;
  /** Any cuff reading at all; without one every part from a cuff is empty. */
  cuff: boolean;
  guideline: BpGuideline;
  week: HomeWeek;
  /** The week's average against the home thresholds, as shown (rounded). */
  category: HomeCategory | null;
  morning30: BpMean | null;
  evening30: BpMean | null;
  weekly: ReturnType<typeof weeklyMeans>;
  drivers: DriverRow[];
  trends: TrendRow[];
  /** Cuff readings over 90 days, and the wearable estimates left out. */
  readings90: number;
  derived90: number;
  today: string;
};

/** A cuff reading at its local minute; a wearable's estimate ("derived") isn't a home measurement. */
export function homeReadings(rows: BloodPressureReading[], tz: string): HomeReading[] {
  return rows
    .filter((r) => r.quality !== "derived")
    .map((r) => {
      const t = wall(r.ts, tz).time;
      return { day: r.day, minute: Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)), sys: r.systolicMmhg, dia: r.diastolicMmhg };
    });
}

export async function getHomeBp(ctx: QueryCtx): Promise<HomeBpVM> {
  const today = ctx.today;
  const guideline = ctx.profile.display?.bp ?? "aha";
  const from90 = addDays(today, -89);
  const stored = (await ctx.store.allBloodPressure()).filter((r) => r.day <= today);
  const readings = homeReadings(stored, ctx.timeZone);
  const week = homeWeek(readings, today);
  const category = week.status === "ok" ? homeCategory(Math.round(week.mean.sys), Math.round(week.mean.dia), guideline) : null;
  const last30 = readings.filter((r) => r.day >= addDays(today, -29));

  // What moves the morning: each day's mean morning systolic over 90 days, against the day before.
  const mornings = new Map<string, number[]>();
  for (const r of readings) if (r.day >= from90 && sessionOf(r.minute) === "morning") mornings.set(r.day, [...(mornings.get(r.day) ?? []), r.sys]);
  const values = new Map([...mornings].map(([d, xs]) => [d, xs.reduce((a, b) => a + b, 0) / xs.length]));
  const rows = await loadDays(ctx, signalsFrom(today), today);
  const drivers: DriverRow[] = values.size ? driversOf(values, await factorDays(ctx, rows, from90, today), today, "bp:morning-sys") : [];

  const recent = stored.filter((r) => r.day >= from90);
  return {
    signal: watchSignal("bp", rows, ctx.profile, today),
    cuff: readings.length > 0,
    guideline,
    week,
    category,
    morning30: meanOf(last30.filter((r) => sessionOf(r.minute) === "morning")),
    evening30: meanOf(last30.filter((r) => sessionOf(r.minute) === "evening")),
    weekly: weeklyMeans(readings, today, 13),
    drivers,
    trends: (await getTrends(ctx)).trends.bp,
    readings90: recent.filter((r) => r.quality !== "derived").length,
    derived90: recent.filter((r) => r.quality === "derived").length,
    today,
  };
}
