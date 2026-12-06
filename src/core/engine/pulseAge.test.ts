import { describe, expect, it } from "vitest";
import { hazard, paceOf, PULSE_AGE_FACTORS, pulseAge, type PulseAgeDay, references } from "./pulseAge";

const day = (o: Partial<PulseAgeDay> = {}): PulseAgeDay => ({
  sleepHours: null,
  sri: null,
  steps: null,
  zone13Min: null,
  zone45Min: null,
  strengthMin: null,
  restingHr: null,
  ...o,
});

describe("hazards", () => {
  it("every factor's reference has a hazard ratio of 1", () => {
    const refs = references(35, "male");
    for (const f of PULSE_AGE_FACTORS) expect(hazard(f, refs[f], 35, "male"), f).toBeCloseTo(1, 4);
  });
  it("bounds penalties and plateaus RHR credit ten bpm below the person's own reference", () => {
    expect(hazard("sleepHours", 3, 35, "male")).toBe(1.24608);
    expect(hazard("restingHr", 120, 35, "female")).toBe(1.2214);
    for (const sex of ["female", "male"] as const) {
      const ref = references(60, sex).restingHr;
      expect(hazard("restingHr", ref - 9, 60, sex)).toBeGreaterThan(hazard("restingHr", ref - 10, 60, sex));
      expect(hazard("restingHr", ref - 20, 60, sex)).toBe(hazard("restingHr", ref - 10, 60, sex));
    }
  });
  it("gives the same additional VO2 max credit above the former ceiling", () => {
    const logRisk = (vo2: number) => Math.log(hazard("vo2max", vo2, 35, "male"));
    expect(logRisk(85) - logRisk(75)).toBeCloseTo(-0.38);
    expect(logRisk(75) - logRisk(65)).toBeCloseTo(-0.38);
  });
});

describe("pulseAge", () => {
  const refs = references(35, "male");
  // Weekly minutes come from the 28-day sum × 0.25: a daily value of weekly / 7 on every day gives the weekly figure.
  const atRef = day({
    sleepHours: refs.sleepHours,
    sri: refs.sri,
    steps: refs.steps,
    zone13Min: refs.cardio / 7,
    zone45Min: 0,
    strengthMin: refs.strength / 7,
    restingHr: refs.restingHr,
  });
  it("at every reference, Pulse Age is the age, with full confidence", () => {
    const r = pulseAge({ age: 35, sex: "male", days: Array(28).fill(atRef), vo2: [refs.vo2max], leanPct: [refs.leanMass] })!;
    expect(r.pulseAge).toBeCloseTo(35, 3);
    expect(r.present).toBe(8);
    expect(r.confidence).toBe(1);
  });
  it("leaves missing sources neutral and keeps measured factors stable when a new source arrives", () => {
    const d = day({ sleepHours: 7.5, sri: 70, steps: 8000, restingHr: refs.restingHr + 10, zone13Min: refs.cardio / 7, zone45Min: 0, strengthMin: 0 });
    const input = { age: 35, sex: "male" as const, days: Array(28).fill(d), vo2: [], leanPct: [] };
    const r = pulseAge(input)!;
    expect(r.present).toBe(5);
    expect(r.deltaYears).toBeCloseTo(1.2 * 0.7066);
    expect(r.factors.find((f) => f.key === "strength")).toMatchObject({ value: null, years: null, confidence: 0 });
    const more = pulseAge({ ...input, leanPct: [refs.leanMass], vo2: [refs.vo2max] })!;
    expect(more.deltaYears).toBe(r.deltaYears);
    expect(more.confidence).toBeGreaterThan(r.confidence);
    expect(more.factors.filter((f) => f.key !== "vo2max" && f.key !== "leanMass")).toEqual(r.factors.slice(0, 6));
  });
  it("applies fixed overlap weights to signed contributions before summing them", () => {
    const d = { ...atRef, sleepHours: 6, steps: 9500, zone13Min: 40, zone45Min: 5, restingHr: 55 };
    const r = pulseAge({ age: 35, sex: "male", days: Array(28).fill(d), vo2: [60], leanPct: [] })!;
    const weights = [0.879, 1, 0.4773, 0.695, 1, 0.7066, 1];
    const measured = r.factors.filter((f) => f.hazard !== null);
    measured.forEach((f, i) => expect(f.years).toBeCloseTo(10 * weights[i] * Math.log(f.hazard!)));
    expect(measured.reduce((sum, f) => sum + f.years!, 0)).toBeCloseTo(r.deltaYears);
  });
  it("counts zones 4–5 minutes twice in one cardio term, weighted once", () => {
    const at = (zone13Min: number, zone45Min: number) =>
      pulseAge({ age: 35, sex: "male", days: Array(28).fill({ ...atRef, zone13Min, zone45Min }), vo2: [], leanPct: [] })!.factors.find((f) => f.key === "cardio")!;
    const mixed = at(10, 5);
    expect(mixed).toEqual(at(20, 0));
    expect(mixed.value).toBeCloseTo(140);
    expect(mixed.years).toBeCloseTo(10 * 0.695 * Math.log(hazard("cardio", 140, 35, "male")));
    expect(at(10, Number.NaN).value).toBeNull();
  });
  it("ranks modeled changes by benefit times observed target frequency, on matching daily and weekly units", () => {
    const days = Array.from({ length: 28 }, (_, i) => ({
      ...atRef,
      steps: i < 14 ? 8000 : i === 27 ? null : 4000,
      sleepHours: i === 0 ? 7.5 : 6,
      zone13Min: i === 0 ? 150 : i === 27 ? null : 0,
      strengthMin: i === 0 ? 40 : 0,
    }));
    const input = { age: 35, sex: "male" as const, days, vo2: [], leanPct: [] };
    const actual = pulseAge(input)!;
    expect(actual.plan).toHaveLength(4);
    const field = { sleepHours: "sleepHours", steps: "steps", cardio: "zone13Min", strength: "strengthMin" } as const;
    const counts = { sleepHours: [1, 28], steps: [14, 27], cardio: [1, 3], strength: [1, 4] };
    for (const item of actual.plan) {
      expect([item.reached, item.observed]).toEqual(counts[item.key]);
      const weekly = item.key === "cardio" || item.key === "strength";
      const changed = days.map((d) => ({ ...d, [field[item.key]]: weekly ? item.target / 7 : item.target }));
      const projected = pulseAge({ ...input, days: changed })!;
      expect(item.benefitYears).toBeCloseTo(actual.pulseAge - projected.pulseAge, 8);
    }
    const priorities = actual.plan.map((p) => p.benefitYears * p.reached / p.observed);
    expect(priorities).toEqual([...priorities].sort((a, b) => b - a));
    expect(actual.plan.map((p) => p.key)).not.toEqual([...actual.plan].sort((a, b) => b.benefitYears - a.benefitYears).map((p) => p.key));
  });
  it("omits changes with a missing source, no complete week, or a target already met", () => {
    const days = Array(6).fill({ ...atRef, sleepHours: 9.5, steps: 10000, zone13Min: 5, strengthMin: 0 });
    expect(pulseAge({ age: 35, sex: "male", days, vo2: [40], leanPct: [] })!.plan).toEqual([]);
    // One observed week met its cardio target. The three unobserved weeks cannot establish a shortfall.
    const oneWeek = Array(7).fill({ ...atRef, zone13Min: 25, strengthMin: 0 });
    const scored = pulseAge({ age: 35, sex: "male", days: oneWeek, vo2: [], leanPct: [] })!;
    expect(scored.plan).toEqual([]);
    expect(scored.factors.find((f) => f.key === "cardio")?.value).toBe(175);
  });
  it("shows nothing below five factors", () => {
    expect(pulseAge({ age: 35, sex: "male", days: Array(28).fill(day({ sleepHours: 7, sri: 80, steps: 9000, restingHr: 60 })), vo2: [], leanPct: [] })).toBeNull();
  });
  it("pace is Pulse Age over age within 0.6–1.6", () => {
    expect(paceOf(30, 35)).toBeCloseTo(30 / 35);
    expect(paceOf(80, 35)).toBe(1.6);
  });
});
