// Glucose (Health › Glucose, `/health/glucose`): with a continuous monitor, the last 14 days' summary (mean, GMI,
// variability, time in ranges, the day's shape), each logged meal's response and what moves the daily mean; with a
// meter, the readings by their relation to a meal. Pulse-only; docs/algorithms/glucose.md.
import { cgmSummary, glucoseConfig, hourlyProfile, mealResponse, mergeMeals, type CgmSummary, type GlucosePoint, type MealResponse } from "@/core/algorithms/glucose";
import type { GlucoseReading } from "@/data/types";
import { addDays, localMidnight, wall } from "@/lib/time";
import { loadDays } from "./common";
import type { QueryCtx } from "./ctx";
import { driversOf, factorDays, type DriverRow } from "./drivers";
import type { FoodData } from "./food";

export const CGM_WINDOW_DAYS = 14;
export const MEAL_DAYS = 14;
const SPOT_DAYS = 90;

export type MealRow = { ts: number; day: string; time: string; foods: string[]; carbs: number | null; response: MealResponse };
export type SpotRow = { id: string; ts: number; day: string; time: string; mgdl: number; relation: string | null };
export type MeanN = { mean: number; n: number } | null;

export type GlucoseVM = {
  /** "cgm" with continuous-monitor days in the last 14; "spot" with readings in 90 days; else "none". */
  kind: "cgm" | "spot" | "none";
  cgm: { summary: CgmSummary; profile: ReturnType<typeof hourlyProfile>; days: { day: string; mean: number; inRange: number }[] } | null;
  meals: MealRow[];
  spot: { fasting: MeanN; beforeMeal: MeanN; afterMeal: MeanN; recent: SpotRow[] } | null;
  drivers: DriverRow[];
  today: string;
};

const pointOf = (r: GlucoseReading, tz: string): GlucosePoint => {
  const t = wall(r.ts, tz).time;
  return { ts: r.ts, day: r.day, minute: Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)), mgdl: r.mgdl };
};
const meanN = (xs: number[]): MeanN => (xs.length ? { mean: xs.reduce((a, b) => a + b, 0) / xs.length, n: xs.length } : null);

/**
 * Which readings come from a continuous monitor: those marked interstitial fluid, and every reading of an app that has a
 * sensor day (48 or more of its readings in a day) among `rows`. So a sensor's partial days (today until noon, its first
 * and last) stay the sensor's, and a meter's reading on a sensor day stays the meter's.
 */
export function sensorOf(rows: readonly GlucoseReading[]): (r: GlucoseReading) => boolean {
  const perDay = new Map<string, number>();
  const apps = new Set<string | null>();
  for (const r of rows) {
    const key = `${r.sourceApplication ?? ""}|${r.day}`;
    const n = (perDay.get(key) ?? 0) + 1;
    perDay.set(key, n);
    if (n >= glucoseConfig.cgmDayReadings) apps.add(r.sourceApplication);
  }
  return (r) => r.specimenSource === "INTERSTITIAL_FLUID" || apps.has(r.sourceApplication);
}

export async function getGlucose(ctx: QueryCtx): Promise<GlucoseVM> {
  const today = ctx.today;
  const tz = ctx.timeZone;
  const from90 = addDays(today, -(SPOT_DAYS - 1));
  const rows = (await ctx.store.glucoseReadings(localMidnight(from90, tz), localMidnight(addDays(today, 1), tz))).filter((r) => r.day <= today);
  const isSensor = sensorOf(rows);
  const fromCgm = addDays(today, -(CGM_WINDOW_DAYS - 1));
  const sensor = rows.filter(isSensor).map((r) => pointOf(r, tz));
  const window = sensor.filter((p) => p.day >= fromCgm);
  const kind: GlucoseVM["kind"] = window.length ? "cgm" : rows.length ? "spot" : "none";

  let cgm: GlucoseVM["cgm"] = null;
  const summary = cgmSummary(window, CGM_WINDOW_DAYS);
  if (summary) {
    const byDay = new Map<string, number[]>();
    for (const p of window) byDay.set(p.day, [...(byDay.get(p.day) ?? []), p.mgdl]);
    const days = [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([day, xs]) => ({ day, mean: xs.reduce((a, b) => a + b, 0) / xs.length, inRange: xs.filter((v) => v >= 70 && v <= 180).length / xs.length }));
    cgm = { summary, profile: hourlyProfile(window), days };
  }

  // Meals: food logged in the last 14 days (Pulse's and Fitbit's), merged when close, each read against the sensor.
  const meals: MealRow[] = [];
  if (sensor.length) {
    const fromMeals = addDays(today, -(MEAL_DAYS - 1));
    const food = (await ctx.store.loggedEntriesOf(["nutrition-log"], localMidnight(fromMeals, tz), ctx.now + 1)).filter((e) => e.day >= fromMeals);
    const times = mergeMeals(food.map((e) => e.ts));
    times.forEach((t, i) => {
      const response = mealResponse(sensor, t, times[i + 1] ?? null);
      if (!response) return;
      const same = food.filter((e) => e.ts >= t && e.ts - t <= 30 * 60).sort((a, b) => a.ts - b.ts).map((e) => e.data as FoodData);
      const carbs = same.reduce<number | null>((a, f) => (f.carbs != null ? (a ?? 0) + f.carbs : a), null);
      meals.push({ ts: t, day: wall(t, tz).day, time: wall(t, tz).time.slice(0, 5), foods: same.map((f) => f.name ?? "").filter(Boolean), carbs, response });
    });
    meals.reverse();
  }

  let spot: GlucoseVM["spot"] = null;
  const meter = rows.filter((r) => !isSensor(r));
  if (meter.length) {
    const of = (rel: string) => meanN(meter.filter((r) => r.relationToMeal === rel).map((r) => r.mgdl));
    spot = {
      fasting: of("FASTING"),
      beforeMeal: of("BEFORE_MEAL"),
      afterMeal: of("AFTER_MEAL"),
      recent: [...meter].reverse().slice(0, 20).map((r) => ({ id: r.id, ts: r.ts, day: r.day, time: wall(r.ts, tz).time.slice(0, 5), mgdl: r.mgdl, relation: r.relationToMeal })),
    };
  }

  // What moves the daily mean: sensor days with at least 70 % of their readings (by the sensor's interval).
  let drivers: DriverRow[] = [];
  if (sensor.length) {
    const byDay = new Map<string, number[]>();
    for (const p of sensor) byDay.set(p.day, [...(byDay.get(p.day) ?? []), p.mgdl]);
    const full = Math.max(...[...byDay.values()].map((xs) => xs.length));
    const values = new Map([...byDay].filter(([, xs]) => xs.length >= 0.7 * full).map(([d, xs]) => [d, xs.reduce((a, b) => a + b, 0) / xs.length]));
    const dayRows = await loadDays(ctx, addDays(from90, -1), today);
    drivers = driversOf(values, await factorDays(ctx, dayRows, from90, today), today, "glucose:mean");
  }

  return { kind, cgm, meals, spot, drivers, today };
}

/** The responses of meals logged on `day`, by entry id (the food log's chip): an entry gets its meal's response. */
export async function mealResponsesOn(ctx: QueryCtx, day: string): Promise<Map<string, MealResponse>> {
  const tz = ctx.timeZone;
  const lo = localMidnight(day, tz);
  const hi = localMidnight(addDays(day, 1), tz);
  const rows = await ctx.store.glucoseReadings(lo - 3600, hi + 4 * 3600);
  const out = new Map<string, MealResponse>();
  if (!rows.length) return out;
  const sensor = rows.map((r) => pointOf(r, tz));
  const food = (await ctx.store.loggedEntriesOf(["nutrition-log"], lo, hi)).filter((e) => e.day === day);
  const times = mergeMeals(food.map((e) => e.ts));
  times.forEach((t, i) => {
    const r = mealResponse(sensor, t, times[i + 1] ?? null);
    if (r) for (const e of food) if (e.ts >= t && e.ts - t <= 30 * 60) out.set(e.id, r);
  });
  return out;
}
