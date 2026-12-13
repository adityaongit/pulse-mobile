// Glucose from Health Connect (docs/algorithms/glucose.md): a continuous monitor's summary (mean, GMI, variability,
// time in ranges, the day's shape), each meal's response, and what spot readings say by their relation to a meal.
// Pure: the caller gives each reading's local day and minute of the day. Nothing here is a diagnosis.

export type GlucosePoint = { ts: number; day: string; minute: number; mgdl: number };

/**
 * The International Consensus on Time in Range's bounds (Battelino 2019): below 54 and 54-69 below range, 70-180 in
 * range, 181-250 and over 250 above. 70-140 is the band Shah 2019's healthy adults spent a median 96 % of the day in.
 */
export const GLUCOSE_RANGES = { veryLow: 54, low: 70, tight: 140, high: 180, veryHigh: 250 } as const;

export const glucoseConfig = {
  /** A day with this many readings counts as continuous-monitor data (one every 30 minutes on average). */
  cgmDayReadings: 48,
  /** GMI needs at least 10 days of data (Bergenstal 2018: at least 10, preferably 14). */
  gmiMinDays: 10,
  /** The consensus reads its targets over 14 days with 70 % of possible readings. */
  fullDays: 14,
  fullCoverage: 0.7,
  /** Gaps longer than this (minutes) are missing data, not the sensor's interval. */
  maxGapMin: 20,
  /** Overnight is 00:00 to 05:59. */
  nightEndMin: 6 * 60,
};

/** GMI (%) = 3.31 + 0.02392 × mean glucose in mg/dL (Bergenstal 2018). */
export const gmi = (meanMgdl: number) => 3.31 + 0.02392 * meanMgdl;

const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
function quantile(s: number[], q: number): number {
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.min(lo + 1, s.length - 1);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
export const median = (xs: number[]) => (xs.length ? quantile(sorted(xs), 0.5) : NaN);

export type RangeShares = { veryLow: number; low: number; tight: number; inRange: number; high: number; veryHigh: number };

/** Shares of readings: below 54; 54-69; 70-140; 70-180; 181-250; over 250 (tight sits inside inRange). */
export function rangeShares(values: number[]): RangeShares {
  const n = values.length || 1;
  const share = (f: (v: number) => boolean) => values.filter(f).length / n;
  const R = GLUCOSE_RANGES;
  return {
    veryLow: share((v) => v < R.veryLow),
    low: share((v) => v >= R.veryLow && v < R.low),
    tight: share((v) => v >= R.low && v <= R.tight),
    inRange: share((v) => v >= R.low && v <= R.high),
    high: share((v) => v > R.high && v <= R.veryHigh),
    veryHigh: share((v) => v > R.veryHigh),
  };
}

/** The sensor's interval in minutes: the median gap between readings, ignoring gaps that are missing data. */
export function intervalMin(points: GlucosePoint[]): number | null {
  const gaps: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const g = (points[i].ts - points[i - 1].ts) / 60;
    if (g > 0 && g <= glucoseConfig.maxGapMin) gaps.push(g);
  }
  return gaps.length ? median(gaps) : null;
}

export type CgmSummary = {
  days: number;
  readings: number;
  /** Share of the window's possible readings present (the consensus asks for 70 %). */
  coverage: number;
  mean: number;
  sd: number;
  /** %CV = SD / mean × 100 (the consensus target is 36 % or less). */
  cv: number;
  /** null under 10 days of data. */
  gmi: number | null;
  ranges: RangeShares;
  overnightMean: number | null;
  /** True with 14 days and 70 % coverage: the consensus's data sufficiency. */
  sufficient: boolean;
};

/** A continuous monitor's summary over `windowDays` days of points (sorted by ts); null with none. */
export function cgmSummary(points: GlucosePoint[], windowDays: number): CgmSummary | null {
  if (points.length < 2) return null;
  const values = points.map((p) => p.mgdl);
  const n = values.length;
  const m = values.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(values.reduce((a, v) => a + (v - m) ** 2, 0) / (n - 1));
  const days = new Set(points.map((p) => p.day)).size;
  const every = intervalMin(points) ?? 15;
  const coverage = Math.min(1, (n * every) / (windowDays * 1440));
  const night = points.filter((p) => p.minute < glucoseConfig.nightEndMin).map((p) => p.mgdl);
  return {
    days,
    readings: n,
    coverage,
    mean: m,
    sd,
    cv: (sd / m) * 100,
    gmi: days >= glucoseConfig.gmiMinDays ? gmi(m) : null,
    ranges: rangeShares(values),
    overnightMean: night.length ? night.reduce((a, b) => a + b, 0) / night.length : null,
    sufficient: days >= glucoseConfig.fullDays && coverage >= glucoseConfig.fullCoverage,
  };
}

/** The day's shape: each hour's 25th, 50th and 75th percentile over every day given; null for an hour with no reading. */
export function hourlyProfile(points: GlucosePoint[]): ({ p25: number; p50: number; p75: number } | null)[] {
  const byHour: number[][] = Array.from({ length: 24 }, () => []);
  for (const p of points) byHour[Math.min(23, Math.floor(p.minute / 60))].push(p.mgdl);
  return byHour.map((xs) => {
    if (!xs.length) return null;
    const s = sorted(xs);
    return { p25: quantile(s, 0.25), p50: quantile(s, 0.5), p75: quantile(s, 0.75) };
  });
}

export const mealConfig = {
  /** Baseline: the median of readings in the 30 minutes up to the meal, at least 2 of them. */
  baselineMin: 30,
  baselineReadings: 2,
  /** The response's area runs 2 hours (FAO/WHO 1998's glycaemic index curve); its peak is looked for over 3. */
  areaMin: 120,
  peakMin: 180,
  /** Readings closer than this to each other, and to both ends of the 2 hours, or the response isn't read. */
  maxGapMin: 30,
  /** Meals this close count as one. */
  mergeMin: 30,
};

export type MealResponse = {
  ts: number;
  baseline: number;
  peak: number;
  /** peak − baseline. */
  rise: number;
  minutesToPeak: number;
  /** Incremental area over 2 hours (mg/dL·min): above the baseline only, by the trapezoid rule. */
  iauc: number;
  /** Another meal started within the 2 hours: the response mixes both. */
  overlapped: boolean;
};

/** Area above zero of the line from (t1, y1) to (t2, y2), y relative to the baseline: a part below it counts nothing. */
function positiveArea(t1: number, y1: number, t2: number, y2: number): number {
  const dt = t2 - t1;
  if (dt <= 0) return 0;
  if (y1 >= 0 && y2 >= 0) return ((y1 + y2) / 2) * dt;
  if (y1 <= 0 && y2 <= 0) return 0;
  // The line crosses the baseline: only the triangle above it counts.
  const top = Math.max(y1, y2);
  return (top * top * dt) / (2 * Math.abs(y2 - y1));
}

/**
 * Incremental area under the curve, ignoring the area beneath the baseline (FAO/WHO 1998): `xs` as minutes from the
 * meal with values relative to the baseline, sorted, from 0 to `until` (the last segment is cut at `until`).
 */
export function incrementalArea(xs: { t: number; y: number }[], until: number): number {
  let area = 0;
  for (let i = 1; i < xs.length; i++) {
    const a = xs[i - 1];
    let b = xs[i];
    if (a.t >= until) break;
    if (b.t > until) b = { t: until, y: a.y + ((b.y - a.y) * (until - a.t)) / (b.t - a.t) };
    area += positiveArea(a.t, a.y, b.t, b.y);
  }
  return area;
}

/** One meal's response from points sorted by ts; null when the readings around it are too sparse to read one. */
export function mealResponse(points: GlucosePoint[], mealTs: number, nextMealTs: number | null = null): MealResponse | null {
  const c = mealConfig;
  const before = points.filter((p) => p.ts >= mealTs - c.baselineMin * 60 && p.ts <= mealTs).map((p) => p.mgdl);
  if (before.length < c.baselineReadings) return null;
  const baseline = median(before);
  const after = points.filter((p) => p.ts > mealTs && p.ts <= mealTs + c.peakMin * 60);
  const area = after.filter((p) => p.ts <= mealTs + c.areaMin * 60);
  if (!area.length) return null;
  // Readings must reach both ends of the 2 hours with no gap over 30 minutes.
  const times = [0, ...area.map((p) => (p.ts - mealTs) / 60)];
  if (c.areaMin - times[times.length - 1] > c.maxGapMin) return null;
  for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] > c.maxGapMin) return null;
  let peak = after[0];
  for (const p of after) if (p.mgdl > peak.mgdl) peak = p;
  const xs = [{ t: 0, y: 0 }, ...after.map((p) => ({ t: (p.ts - mealTs) / 60, y: p.mgdl - baseline }))];
  return {
    ts: mealTs,
    baseline,
    peak: peak.mgdl,
    rise: peak.mgdl - baseline,
    minutesToPeak: (peak.ts - mealTs) / 60,
    iauc: incrementalArea(xs, c.areaMin),
    overlapped: nextMealTs != null && nextMealTs - mealTs < c.areaMin * 60,
  };
}

/** Meal times merged: a time within 30 minutes of the one before joins it (the first time stands). Sorted. */
export function mergeMeals(times: number[]): number[] {
  const out: number[] = [];
  for (const t of sorted(times)) if (!out.length || t - out[out.length - 1] > mealConfig.mergeMin * 60) out.push(t);
  return out;
}
