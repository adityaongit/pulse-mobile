// Own algorithm (docs/algorithms/drivers.md): for a daily outcome (morning systolic pressure, mean glucose) and yes/no
// factors the caller lines up with each outcome day (a journal behaviour the day before, a short night, a hard day),
// the difference in the outcome between "yes" and "no" days, Δ = mean(yes) − mean(no), with a seeded 90 % percentile
// bootstrap CI, as journalImpact does for Recovery. An association over the person's own days, never a cause.
import { mean } from "../scoring/forecast";
import { percentile } from "../scoring/strain";
import { hash, mulberry32 } from "./journalImpact";

export const driversConfig = {
  /** Outcome days looked at, ending on `asOf` (*tunable*). */
  windowDays: 90,
  /** Minimum "yes" days and minimum "no" days (*tunable*). */
  minDays: 5,
  resamples: 1000,
  ciLevel: 0.9,
};

/** One outcome day: its value and the factors that applied to it; null (or a missing key) when a factor is unknown. */
export type DriverDay = { day: string; value: number; factors: Record<string, boolean | null> };

/** "higher": the outcome is higher on yes days (the CI is above zero); "lower": below; otherwise no clear effect. */
export type DriverLabel = "higher" | "lower" | "no_clear_effect" | "not_enough_data";

export type DriverEffect = { factor: string; nYes: number; nNo: number; meanYes: number | null; meanNo: number | null; delta: number | null; ciLow: number | null; ciHigh: number | null; label: DriverLabel };

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

function bootstrapCI(yes: number[], no: number[], key: string): [number, number] {
  const { resamples, ciLevel } = driversConfig;
  const next = mulberry32(hash(key));
  const resampleMean = (xs: number[]) => {
    let s = 0;
    for (let i = 0; i < xs.length; i++) s += xs[Math.floor(next() * xs.length)];
    return s / xs.length;
  };
  const diffs = Array.from({ length: resamples }, () => resampleMean(yes) - resampleMean(no)).sort((a, b) => a - b);
  const tail = ((1 - ciLevel) / 2) * 100;
  return [percentile(diffs, tail), percentile(diffs, 100 - tail)];
}

function effect(factor: string, yes: number[], no: number[], key: string): DriverEffect {
  const n = { factor, nYes: yes.length, nNo: no.length };
  if (yes.length < driversConfig.minDays || no.length < driversConfig.minDays) {
    return { ...n, meanYes: null, meanNo: null, delta: null, ciLow: null, ciHigh: null, label: "not_enough_data" };
  }
  const [ciLow, ciHigh] = bootstrapCI(yes, no, `${key}:${factor}`);
  const label: DriverLabel = ciLow > 0 ? "higher" : ciHigh < 0 ? "lower" : "no_clear_effect";
  return { ...n, meanYes: mean(yes), meanNo: mean(no), delta: mean(yes) - mean(no), ciLow, ciHigh, label };
}

/**
 * Every factor seen in the window (asOf − 89 … asOf). `key` seeds the bootstrap (one stream per outcome and factor), so
 * results never depend on the order of days or factors. Sorted: clear effects by |Δ| descending, then no clear effect,
 * then not enough data; ties by factor.
 */
export function driverEffects(days: DriverDay[], asOf: string, key: string): DriverEffect[] {
  const from = addDays(asOf, -(driversConfig.windowDays - 1));
  const arms = new Map<string, { yes: number[]; no: number[] }>();
  for (const d of [...days].sort((a, b) => a.day.localeCompare(b.day))) {
    if (d.day < from || d.day > asOf || !Number.isFinite(d.value)) continue;
    for (const [f, v] of Object.entries(d.factors)) {
      if (v == null) continue;
      const a = arms.get(f) ?? { yes: [], no: [] };
      arms.set(f, a);
      (v ? a.yes : a.no).push(d.value);
    }
  }
  const out = [...arms].map(([f, a]) => effect(f, a.yes, a.no, key));
  const rank = (e: DriverEffect) => (e.label === "not_enough_data" ? -2 : e.label === "no_clear_effect" ? -1 : Math.abs(e.delta ?? 0));
  return out.sort((a, b) => rank(b) - rank(a) || a.factor.localeCompare(b.factor));
}
