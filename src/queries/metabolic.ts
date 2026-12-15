// Metabolic health (Health › Metabolic): the watch's insulin resistance signal, the indices from the latest fasting
// panel, Phenotypic Age from the blood markers, the Google Health app's monthly trends as typed in, and the months laid
// beside what the phone measured. Pulse-only (no halo counterpart). Nothing here is a diagnosis;
// docs/algorithms/metabolic.md and watch-signals.md have the sources.
import { bmiOf, metabolicIndices, type IndexKey, type IndexResult } from "@/core/algorithms/metabolic";
import { PHENOAGE_MARKERS, phenoAge } from "@/core/algorithms/phenoAge";
import type { Metric } from "@/lib/reasons";
import { addDays, daysBetween, fractionalYears } from "@/lib/time";
import { dayStrainOf, finite, loadDays, none, ok, vo2Of, type DayRow } from "./common";
import type { QueryCtx } from "./ctx";
import { panelValues, readPanels, type LabPanel } from "./labs";
import { TREND_LEVELS, type TrendData, type TrendKind, type TrendLevel } from "./log";
import { signalsFrom, watchSignal, type WatchSignalVM } from "./watchSignals";

/** Markers drawn further apart than this don't make one Phenotypic Age. */
export const PHENO_WINDOW_DAYS = 90;
/** A weight this close to the draw counts for its BMI. */
const WEIGHT_WINDOW_DAYS = 30;

export type IndicesVM = { panelId: string; day: string; results: IndexResult[] };
export type PhenoVM = { value: number; age: number; delta: number; day: string; panels: number };
export type TrendRow = { id: string; month: string; level: TrendLevel; text: string | null };
export type MonthRow = {
  month: string;
  steps: number | null;
  sleepH: number | null;
  rhr: number | null;
  hrv: number | null;
  vo2: number | null;
  weight: number | null;
  strain: number | null;
  alcoholDays: number;
  /** Days with any of the above. */
  days: number;
  ir: TrendLevel | null;
  bp: TrendLevel | null;
};
export const MONTH_FIELDS = ["steps", "sleepH", "rhr", "hrv", "vo2", "weight", "strain", "alcoholDays"] as const;
export type MonthField = (typeof MONTH_FIELDS)[number];
/** Months the trend called higher against months it called typical, field by field: only with 3 of each. */
export type TrendCompare =
  | { kind: TrendKind; higher: number; typical: number; rows: { field: MonthField; higher: number | null; typical: number | null }[] }
  | { kind: TrendKind; higher: number; typical: number; rows: null };

export type MetabolicVM = {
  /** From the watch, sharpened by weight and a fasting panel when there are any. */
  signal: WatchSignalVM;
  /** The newest panel that gives an index, else the newest panel with what it lacks; null with no panel at all. */
  indices: IndicesVM | null;
  /** Each index across panels, oldest first. */
  history: Record<IndexKey, { day: string; value: number }[]>;
  pheno: Metric<PhenoVM> & { missing?: string[] };
  /** The latest Pulse Age (the engine's, from the wearable), for comparison. */
  pulseAge: number | null;
  trends: Record<TrendKind, TrendRow[]>;
  months: MonthRow[];
  compare: Record<TrendKind, TrendCompare>;
  today: string;
};

const monthOf = (day: string) => day.slice(0, 7);
/** The first day of the month `n` months from `month`. */
export function monthStep(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** BMI on `day`: the weight nearest it within 30 days, with the profile's height. */
function bmiOn(rows: Map<string, DayRow>, day: string, heightCm: number | null): number | null {
  if (!heightCm) return null;
  for (let i = 0; i <= WEIGHT_WINDOW_DAYS; i++) {
    for (const d of i ? [addDays(day, -i), addDays(day, i)] : [day]) {
      const kg = rows.get(d)?.metrics?.weightKg;
      if (finite(kg) && kg > 0) return bmiOf(kg, heightCm);
    }
  }
  return null;
}

/** The latest value of each Phenotypic Age marker, newest panel first, all within the window of the newest. */
export function phenoFrom(panels: LabPanel[], birthDate: string): Metric<PhenoVM> & { missing?: string[] } {
  const got = new Map<string, { v: number; day: string }>();
  let newest: string | null = null;
  const used = new Set<string>();
  for (const p of panels) {
    const values = panelValues(p);
    const has = PHENOAGE_MARKERS.filter((k) => values[k] != null && !got.has(k));
    if (!has.length) continue;
    newest ??= p.day;
    if (daysBetween(p.day, newest) > PHENO_WINDOW_DAYS) break;
    for (const k of has) got.set(k, { v: values[k], day: p.day });
    used.add(p.id);
    if (got.size === PHENOAGE_MARKERS.length) break;
  }
  const missing = PHENOAGE_MARKERS.filter((k) => !got.has(k));
  if (missing.length || !newest) return { ...none<PhenoVM>("no_data"), missing: [...missing] };
  const v = (k: (typeof PHENOAGE_MARKERS)[number]) => got.get(k)!.v;
  const age = fractionalYears(birthDate, newest);
  const value = phenoAge({
    // Catalogue units to the paper's: albumin g/dL → g/L, creatinine mg/dL → µmol/L, glucose mg/dL → mmol/L, CRP mg/L → mg/dL.
    albuminGL: v("albumin") * 10,
    creatinineUmolL: v("creatinine") * 88.4,
    glucoseMmolL: v("glucose") / 18.016,
    crpMgDl: v("crp") / 10,
    lymphocytePct: v("lymphocyte_pct"),
    mcvFl: v("mcv"),
    rdwPct: v("rdw"),
    alpUL: v("alp"),
    wbcK: v("wbc"),
    age,
  });
  if (!Number.isFinite(value)) return { ...none<PhenoVM>("no_data"), missing: [] };
  return ok({ value, age, delta: value - age, day: newest, panels: used.size });
}

function trendsOf(rows: { id: string; type: string; data: unknown }[]): Record<TrendKind, TrendRow[]> {
  const out: Record<TrendKind, TrendRow[]> = { bp: [], ir: [] };
  for (const r of rows) {
    const d = r.data as Partial<TrendData> | null;
    if (!d || typeof d.month !== "string" || !TREND_LEVELS.includes(d.level as TrendLevel)) continue;
    const kind: TrendKind = r.type === "bp-trend" ? "bp" : "ir";
    out[kind].push({ id: r.id, month: d.month, level: d.level as TrendLevel, text: d.text?.trim() || null });
  }
  for (const k of ["bp", "ir"] as const) out[k].sort((a, b) => (a.month < b.month ? 1 : -1));
  return out;
}

/** The phone's month, field by field: means over the days that have each, and the days logged with alcohol. */
function monthRows(rows: Map<string, DayRow>, alcohol: Set<string>, months: string[], trends: Record<TrendKind, TrendRow[]>): MonthRow[] {
  const level = (k: TrendKind, m: string) => trends[k].find((t) => t.month === m)?.level ?? null;
  return months.map((month) => {
    const days = [...rows.values()].filter((r) => monthOf(r.day) === month);
    const pick = (f: (r: DayRow) => number | null | undefined) => avg(days.map(f).filter(finite));
    const any = days.filter((r) => r.metrics || r.s1 || r.sleep?.main);
    return {
      month,
      steps: pick((r) => r.metrics?.steps),
      sleepH: pick((r) => (r.sleep?.main ? r.sleep.main.asleepMin / 60 : null)),
      rhr: pick((r) => r.rhr),
      hrv: pick((r) => r.metrics?.hrvMs),
      vo2: pick((r) => vo2Of(r)?.value),
      weight: pick((r) => r.metrics?.weightKg),
      strain: pick((r) => dayStrainOf(r.s1)),
      alcoholDays: days.filter((r) => alcohol.has(r.day)).length,
      days: any.length,
      ir: level("ir", month),
      bp: level("bp", month),
    };
  });
}

/** Higher months against typical ones, by mean of each field: only with at least 3 of each (12 points a year at most). */
export function compareMonths(kind: TrendKind, months: MonthRow[], min = 3): TrendCompare {
  const of = (l: TrendLevel) => months.filter((m) => m[kind] === l && m.days > 0);
  const higher = of("higher");
  const typical = of("typical");
  if (higher.length < min || typical.length < min) return { kind, higher: higher.length, typical: typical.length, rows: null };
  const mean = (ms: MonthRow[], f: MonthField) => avg(ms.map((m) => m[f]).filter(finite));
  return { kind, higher: higher.length, typical: typical.length, rows: MONTH_FIELDS.map((field) => ({ field, higher: mean(higher, field), typical: mean(typical, field) })) };
}

/** The saved monthly trends, newest month first (the trend log page). */
export async function getTrends(ctx: QueryCtx): Promise<{ trends: Record<TrendKind, TrendRow[]>; today: string }> {
  return { trends: trendsOf(await ctx.store.loggedEntriesOf(["bp-trend", "ir-trend"])), today: ctx.today };
}

export async function getMetabolic(ctx: QueryCtx): Promise<MetabolicVM> {
  const today = ctx.today;
  const months = Array.from({ length: 12 }, (_, i) => monthStep(monthOf(today), -i));
  const [panels, trendEntries, journal] = await Promise.all([readPanels(ctx.store), ctx.store.loggedEntriesOf(["bp-trend", "ir-trend"]), ctx.store.allJournal()]);
  // The months' days and the signal's (from a month earlier), and every panel's day (± the weight window) for BMI.
  const from = panels.map((p) => addDays(p.day, -WEIGHT_WINDOW_DAYS)).reduce((a, d) => (d < a ? d : a), signalsFrom(today));
  const rows = await loadDays(ctx, from, today);

  const history: MetabolicVM["history"] = { tyg: [], tgHdl: [], homaIr: [], metsIr: [] };
  let indices: IndicesVM | null = null;
  let fallback: IndicesVM | null = null;
  for (const p of panels) {
    const results = metabolicIndices(panelValues(p), p.data.fasting, bmiOn(rows, p.day, ctx.profile.heightCm));
    for (const r of results) if (r.value != null) history[r.key].unshift({ day: p.day, value: r.value });
    if (!indices && results.some((r) => r.value != null)) indices = { panelId: p.id, day: p.day, results };
    fallback ??= { panelId: p.id, day: p.day, results };
  }

  let pulseAge: number | null = null;
  for (let d = today; d >= addDays(today, -14); d = addDays(d, -1)) {
    const hs = rows.get(d)?.healthspan;
    if (hs && hs.reason === null) {
      pulseAge = hs.pulseAge;
      break;
    }
  }

  const trends = trendsOf(trendEntries);
  const alcohol = new Set(journal.filter((j) => j.tag === "alcohol" && j.value > 0).map((j) => j.day));
  const monthTable = monthRows(rows, alcohol, months, trends);
  return {
    signal: watchSignal("ir", rows, ctx.profile, today, panels),
    indices: indices ?? fallback,
    history,
    pheno: phenoFrom(panels, ctx.profile.birthDate),
    pulseAge,
    trends,
    months: monthTable,
    compare: { ir: compareMonths("ir", monthTable), bp: compareMonths("bp", monthTable) },
    today,
  };
}
