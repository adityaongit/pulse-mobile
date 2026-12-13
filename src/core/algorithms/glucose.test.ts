import { describe, expect, it } from "vitest";
import { cgmSummary, gmi, hourlyProfile, incrementalArea, intervalMin, mealResponse, mergeMeals, rangeShares, type GlucosePoint } from "./glucose";

const T0 = Date.parse("2026-11-01T00:00:00Z") / 1000;
const day = (i: number) => new Date((T0 + i * 86400) * 1000).toISOString().slice(0, 10);
/** A sensor reading every 15 minutes for `days` days, its value a function of the minute since the start. */
function trace(days: number, value: (min: number) => number, from = T0): GlucosePoint[] {
  const out: GlucosePoint[] = [];
  for (let m = 0; m < days * 1440; m += 15) {
    const ts = from + m * 60;
    out.push({ ts, day: new Date(ts * 1000).toISOString().slice(0, 10), minute: m % 1440, mgdl: value(m) });
  }
  return out;
}

describe("glucose summaries", () => {
  it("GMI is Bergenstal's line", () => {
    expect(gmi(100)).toBeCloseTo(5.702, 6);
    expect(gmi(150)).toBeCloseTo(6.898, 6);
  });

  it("shares readings by the consensus ranges, the tight band inside the range", () => {
    expect(rangeShares([50, 60, 100, 150, 200, 300])).toEqual({ veryLow: 1 / 6, low: 1 / 6, tight: 1 / 6, inRange: 2 / 6, high: 1 / 6, veryHigh: 1 / 6 });
    expect(rangeShares([54, 70, 140, 180, 250])).toEqual({ veryLow: 0, low: 0.2, tight: 0.4, inRange: 0.6, high: 0.2, veryHigh: 0 });
  });

  it("summarises 14 days of a sensor and says when there is too little for GMI", () => {
    const points = trace(14, (m) => (m % 1440 < 360 ? 90 : 110));
    const s = cgmSummary(points, 14)!;
    expect(s).toMatchObject({ days: 14, readings: 14 * 96, coverage: 1, overnightMean: 90, sufficient: true });
    expect(s.mean).toBeCloseTo(105, 10);
    expect(s.gmi).toBeCloseTo(gmi(105), 10);
    expect(s.cv).toBeCloseTo((s.sd / 105) * 100, 10);
    expect(intervalMin(points)).toBe(15);
    const short = cgmSummary(trace(5, () => 100), 14)!;
    expect(short).toMatchObject({ days: 5, gmi: null, sufficient: false });
    expect(short.coverage).toBeCloseTo(5 / 14, 10);
    expect(cgmSummary([], 14)).toBeNull();
  });

  it("draws the day's shape hour by hour", () => {
    const h = hourlyProfile(trace(2, (m) => (m % 1440 < 60 ? 80 + (m % 60) : 120)));
    // Hour 0 reads 80, 95, 110 and 125 on both days.
    expect(h[0]).toEqual({ p25: 91.25, p50: 102.5, p75: 113.75 });
    expect(h[5]).toEqual({ p25: 120, p50: 120, p75: 120 });
    expect(hourlyProfile([])[3]).toBeNull();
  });
});

describe("meal responses", () => {
  it("counts only the area above the baseline, by the trapezoid rule", () => {
    expect(incrementalArea([{ t: 0, y: 0 }, { t: 60, y: 60 }, { t: 120, y: 0 }], 120)).toBe(3600);
    expect(incrementalArea([{ t: 0, y: 0 }, { t: 30, y: 30 }, { t: 60, y: -30 }, { t: 120, y: -30 }], 120)).toBe(675);
    expect(incrementalArea([{ t: 0, y: 0 }, { t: 60, y: 60 }, { t: 180, y: 60 }], 120)).toBe(5400);
  });

  it("reads a meal's rise, peak and area from a sensor trace", () => {
    const meal = T0 + 12 * 3600;
    // Flat 90 before, up to 150 at 45 minutes, back to 90 at 120.
    const points = trace(1, (m) => {
      const t = m - 720;
      if (t <= 0) return 90;
      if (t <= 45) return 90 + (60 * t) / 45;
      if (t <= 120) return 150 - (60 * (t - 45)) / 75;
      return 90;
    });
    const r = mealResponse(points, meal)!;
    expect(r).toMatchObject({ ts: meal, baseline: 90, peak: 150, rise: 60, minutesToPeak: 45, overlapped: false });
    expect(r.iauc).toBeCloseTo(0.5 * 120 * 60, 6);
    expect(mealResponse(points, meal, meal + 90 * 60)?.overlapped).toBe(true);
  });

  it("reads nothing from sparse readings", () => {
    const meal = T0 + 12 * 3600;
    const points = trace(1, () => 100);
    expect(mealResponse(points.filter((p) => p.ts < meal - 20 * 60 || p.ts > meal), meal)).toBeNull();
    expect(mealResponse(points.filter((p) => p.ts <= meal + 60 * 60), meal)).toBeNull();
    expect(mealResponse(points.filter((p) => p.ts <= meal || p.ts > meal + 45 * 60), meal)).toBeNull();
    expect(mealResponse(points, meal)).toMatchObject({ rise: 0, iauc: 0 });
  });

  it("merges meals logged close together", () => {
    // Each joins the meal it is within 30 minutes of the start of.
    expect(mergeMeals([T0 + 3600, T0, T0 + 600, T0 + 1801])).toEqual([T0, T0 + 1801]);
    expect(day(1)).toBe("2026-11-02");
  });
});
