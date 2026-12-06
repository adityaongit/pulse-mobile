// Pulse Age: chronological age plus the years eight physiological factors add or take away, each a hazard ratio from a
// 28-day window turned into years as 10·ln(HR). Reference study, biological-age-muscular.md § Physiological factors and
// § Composite. Nutrition, alcohol, smoking and blood (PhenoAge) are left out: Health Connect has no data for them.
// Missing factors contribute zero years. The fixed overlap weights and the five-factor gate are in docs/engine-plan.md.
import { clamp, mean } from "./math";
import type { Sex } from "./sleep";

export const PULSE_AGE_FACTORS = ["sleepHours", "sri", "steps", "cardio", "strength", "restingHr", "vo2max", "leanMass"] as const;
export type PulseAgeFactor = (typeof PULSE_AGE_FACTORS)[number];
export const MIN_FACTORS = 5;
export const WINDOW_DAYS = 28;

// WEAR-ME log-hazard weights (Lee et al., arXiv:2611.08568 §4.1.3). Cardio is the study's one active-zone term, so its
// weight applies once. The study's optional factors and the Pulse-specific strength and lean-mass factors retain unit weight.
const OVERLAP_WEIGHT: Record<PulseAgeFactor, number> = {
  sleepHours: 0.8790, sri: 1, steps: 0.4773, cardio: 0.6950,
  strength: 1, restingHr: 0.7066, vo2max: 1, leanMass: 1,
};

/** A day's cardio minutes on the Active Zone Minutes rule: zones 2–3 once, zones 4–5 twice. Null when either is unknown. */
const cardioMin = (d: PulseAgeDay) => (d.zone13Min == null || d.zone45Min == null ? null : d.zone13Min + 2 * d.zone45Min);

/** One day of the window; null where the day has no value. */
export type PulseAgeDay = {
  sleepHours: number | null;
  /** Sleep Consistency, 0–100. */
  sri: number | null;
  steps: number | null;
  /** Minutes in zones 2–3 and 4–5, and strength-workout minutes. */
  zone13Min: number | null;
  zone45Min: number | null;
  strengthMin: number | null;
  restingHr: number | null;
};

type Row = [number, number, number, number];
/** [lower, upper) age rows: male, female. */
const RHR_REF: Row[] = [
  [0, 26, 61, 65],
  [26, 36, 61, 64],
  [36, 46, 62, 64],
  [46, 56, 63, 65],
  [56, 66, 61, 64],
];
const VO2_REF: Row[] = [
  [0, 20, 48, 37.6],
  [20, 30, 48, 37.6],
  [30, 40, 42.4, 30.2],
  [40, 50, 37.8, 26.7],
  [50, 60, 32.6, 23.4],
  [60, 70, 28.2, 20],
  [70, 80, 24.4, 18.3],
];
/** Body fat mean and SD: [lower, upper, male mean, male SD, female mean, female SD]. */
const BF_REF: [number, number, number, number, number, number][] = [
  [0, 20, 17, 7.78, 30, 6.82],
  [20, 40, 21.2, 6.82, 32.5, 7.71],
  [40, 60, 25.2, 5.19, 36.4, 6.45],
  [60, 80, 27.3, 5.26, 38.9, 5.41],
];
const ref = (rows: Row[], age: number, male: boolean, fallback: [number, number]) => {
  const r = rows.find(([lo, hi]) => lo <= age && age < hi);
  return r ? (male ? r[2] : r[3]) : male ? fallback[0] : fallback[1];
};

/** Each factor's reference: the value whose hazard ratio is 1. */
export function references(age: number, sex: Sex): Record<PulseAgeFactor, number> {
  const male = sex === "male";
  const bf = BF_REF.find(([lo, hi]) => lo <= age && age < hi) ?? [0, 0, 27.3, 4.89, 36.9, 5.56];
  return {
    sleepHours: 7.5,
    sri: 70,
    steps: age < 60 ? 8000 : 6000,
    cardio: 246 * Math.log(0.46 / 0.25),
    strength: 15.14 * Math.log(0.3348 / 0.173),
    restingHr: ref(RHR_REF, age, male, [62, 64]),
    vo2max: ref(VO2_REF, age, male, [24.4, 18.3]),
    leanMass: 100 - (male ? bf[2] : bf[4]),
  };
}

/** Each factor's marginal hazard ratio (reference study, biological-age-muscular.md § Per-factor kernels). */
export function hazard(f: PulseAgeFactor, x: number, age: number, sex: Sex): number {
  const male = sex === "male";
  switch (f) {
    case "sleepHours":
      return clamp(Math.exp(0.05 * (x - 7.5) * (x - 9)), 0.9802, 1.24608);
    case "sri":
      return clamp(Math.exp((70 - x) * (x > 70 ? 0.007 : 0.015)), 0.74082, 1.16183);
    case "steps": {
      const [target, cap] = age < 60 ? [8000, 10000] : [6000, 8000];
      return clamp((clamp(x, 1, cap) / target) ** -0.26, 0.90484, 1.24608);
    }
    case "cardio":
      return clamp(0.75 + 0.46 * Math.exp(-x / 246), 0.74082, 1.10517);
    case "strength":
      return clamp(0.827 + 0.3348 * Math.exp(-x / 15.14), 0.84366, 1.10517);
    case "restingHr":
      return Math.min(1.2214, Math.exp(0.012 * Math.max(-10, x - ref(RHR_REF, age, male, [62, 64]))));
    case "vo2max":
      return Math.min(1.28403, Math.exp(0.038 * (ref(VO2_REF, age, male, [24.4, 18.3]) - x)));
    case "leanMass": {
      const bf = BF_REF.find(([lo, hi]) => lo <= age && age < hi) ?? [0, 0, 27.3, 4.89, 36.9, 5.56];
      const [m, sd] = male ? [bf[2], bf[3]] : [bf[4], bf[5]];
      if (sd <= 0) return 1;
      const z = (m - (100 - x)) / sd;
      return clamp(z < 0 ? 1 + 0.12 * z * z : 1 - Math.max(0, 0.005 * (age - 35)) * z, 0.95123, 1.49182);
    }
  }
}

export type FactorResult = { key: PulseAgeFactor; value: number | null; hazard: number | null; years: number | null; confidence: number };

const factorYears = (key: PulseAgeFactor, hr: number) => 10 * OVERLAP_WEIGHT[key] * Math.log(Math.max(Number.MIN_VALUE, hr));

type PlanFactor = "steps" | "sleepHours" | "cardio" | "strength";
/** A target in the factor's native units, its modeled score reduction, and its frequency in observed days or weeks. */
export type PulseAgePlanItem = { key: PlanFactor; target: number; benefitYears: number; reached: number; observed: number };
export type PulseAge = { pulseAge: number; deltaYears: number; confidence: number; present: number; factors: FactorResult[]; plan: PulseAgePlanItem[] };

/** Sum complete seven-day blocks ending at the score date. An unobserved day leaves that week's total unknown. */
function weeklyTotals(days: readonly PulseAgeDay[], of: (d: PulseAgeDay) => number | null): number[] {
  const totals: number[] = [];
  for (let end = days.length; end >= 7; end -= 7) {
    const week = days.slice(end - 7, end).map(of);
    if (week.every((v): v is number => v != null && Number.isFinite(v))) totals.push(week.reduce((sum, v) => sum + v, 0));
  }
  return totals;
}

/** Model one habit at a time, holding all other contributions fixed. Frequency and target use the same unit of time. */
function whatIfPlan(age: number, sex: Sex, days: readonly PulseAgeDay[], factors: FactorResult[], rawAge: number): PulseAgePlanItem[] {
  const refs = references(age, sex);
  const targets = { steps: refs.steps, sleepHours: refs.sleepHours, cardio: 150, strength: 40 };
  const plan: PulseAgePlanItem[] = [];
  for (const { key, value, years } of factors) {
    if (key !== "steps" && key !== "sleepHours" && key !== "cardio" && key !== "strength") continue;
    const target = targets[key];
    if (value == null || years == null || value >= target) continue;
    const observations = key === "cardio" || key === "strength"
      ? weeklyTotals(days, key === "cardio" ? cardioMin : (d) => d.strengthMin)
      : days.map((d) => d[key]).filter((v): v is number => v != null && Number.isFinite(v));
    const reached = observations.filter((v) => v >= target).length;
    if (reached === observations.length) continue; // No comparable periods, or every observed period met the target.
    const atTarget = factorYears(key, hazard(key, target, age, sex));
    const benefitYears = clamp(rawAge, 0, 150) - clamp(rawAge - years + atTarget, 0, 150);
    if (benefitYears < 0.005) continue; // Below the plan's display precision.
    plan.push({ key, target, benefitYears, reached, observed: observations.length });
  }
  const priority = (item: PulseAgePlanItem) => item.benefitYears * item.reached / item.observed;
  return plan.sort((a, b) => priority(b) - priority(a) || b.benefitYears - a.benefitYears);
}

type PulseAgeInput = { age: number; sex: Sex; days: readonly PulseAgeDay[]; vo2: readonly number[]; leanPct: readonly number[] };

/**
 * Pulse Age for the week starting W, from the 28 calendar days before W (oldest first) and the VO2 max and lean-mass %
 * readings in them. `age` is chronological age at W in years (365.25-day years). Null below MIN_FACTORS factors.
 */
export function assessPulseAge(a: PulseAgeInput): { measured: PulseAgeFactor[]; score: PulseAge | null } {
  const finite = (xs: (number | null)[]) => xs.filter((v): v is number => v != null && Number.isFinite(v));
  const daily = (key: keyof PulseAgeDay) => finite(a.days.map((d) => d[key]));
  const average = (values: readonly number[], fullConfidenceDays: number) => ({
    value: mean(values), confidence: Math.min(1, values.length / fullConfidenceDays),
  });
  const weekly = (of: (d: PulseAgeDay) => number | null, strength = false) => {
    const weeks = weeklyTotals(a.days, of);
    // Without a recorded strength session the watch cannot distinguish missing logs from inactivity.
    if (strength && !weeks.some((minutes) => minutes > 0)) return { value: null, confidence: 0 };
    return { value: mean(weeks), confidence: Math.min(1, weeks.length * 7 / 20) };
  };
  const inputs = {
    sleepHours: average(daily("sleepHours"), 20),
    sri: average(daily("sri"), 20),
    steps: average(daily("steps"), 20),
    cardio: weekly(cardioMin),
    strength: weekly((d) => d.strengthMin, true),
    restingHr: average(daily("restingHr"), 20),
    vo2max: average(a.vo2.filter(Number.isFinite), 1),
    leanMass: average(a.leanPct.filter(Number.isFinite), 1),
  };

  const factors: FactorResult[] = PULSE_AGE_FACTORS.map((key) => {
    const { value, confidence } = inputs[key];
    const hr = value == null ? null : hazard(key, value, a.age, a.sex);
    return { key, value, hazard: hr, years: hr == null ? null : factorYears(key, hr), confidence };
  });
  const present = factors.filter((f) => f.years != null);
  const measured = present.map((f) => f.key);
  if (present.length < MIN_FACTORS) return { measured, score: null };
  const delta = present.reduce((s, f) => s + f.years!, 0);
  const pulse = clamp(a.age + delta, 0, 150);
  const plan = whatIfPlan(a.age, a.sex, a.days, factors, a.age + delta);
  return { measured, score: { pulseAge: pulse, deltaYears: pulse - a.age, confidence: mean(factors.map((f) => f.confidence))!, present: present.length, factors, plan } };
}

export const pulseAge = (a: PulseAgeInput): PulseAge | null => assessPulseAge(a).score;

/** The projection rate: Pulse Age over age, within 0.6–1.6 (display only, the study's projection). */
export const paceOf = (pulse: number, age: number) => (age > 0 ? clamp(pulse / age, 0.6, 1.6) : 0.6);
