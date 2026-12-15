// Watch signals (docs/algorithms/watch-signals.md): how far a month of the watch's own values (resting heart rate, HRV,
// steps, time in bed) sits towards what people with high blood pressure, or with insulin resistance, showed in Google's
// open WEAR-ME data, against the person's own three months before. Formulas fitted by scripts/fitWatchSignals.ts.
// Neither is a measurement: no mmHg and no HOMA-IR is ever shown, only a direction, what moved it, and the study's thirds.
import { mean } from "../scoring/forecast";

export const watchSignalsConfig = {
  /** A month counts from this many measured days: the fewest the All of Us step study kept (Master 2022, PMC9671804). */
  monthDays: 15,
  /** The months before it that make the person's usual, and the measured days they need together (*tunable*). */
  beforeMonths: 3,
  beforeDays: 30,
  /** A day under this many steps isn't a worn day (Master 2022). */
  minSteps: 100,
  /**
   * A change is called one when it is this large, as a share (odds of high blood pressure, and HOMA-IR), and this many
   * standard errors from none. Set by the script's check: of 100 months in which a person's habits don't change, about 3
   * are called changed when 30 % of a day's deviation is left in the next, and 6 to 13 when 60 % is. At 1.645, a 90 %
   * range, it was up to 19: days that resemble each other make a change look surer than it is.
   */
  minChange: { bp: 0.25, ir: 0.15 },
  minErrors: 3,
  /** The study's ages in whole years: outside them its thirds say nothing. */
  ages: [21, 80],
} as const;

export type SignalKind = "bp" | "ir";

/** A day the watch measured in full. `bedH`: the main sleep's hours in bed, which is what the study's duration matches. */
export type WatchDay = { rhr: number; hrv: number; steps: number; bedH: number };

/** What the watch gives a formula, named for the unit its coefficient is per: natural log, thousands of steps, hours. */
export type WatchFeature = "rhr" | "lnHrv" | "kSteps" | "bedH" | "bedSdH";
export type Feature = WatchFeature | "age" | "female" | "bmi" | "lnGlucose" | "lnTg" | "lnHdl";
export type Values = Partial<Record<Feature, number>>;

/**
 * One fitted formula. `bp` gives the log odds of reported high blood pressure, the others ln(HOMA-IR). `cuts` split the
 * study's people into thirds by score; `per100` is how many in 100 of each third had the condition (HOMA-IR over 2.9 for
 * insulin resistance), among people the formula hadn't seen.
 */
export type SignalModel = { intercept: number; coef: Values; cuts: readonly [number, number]; per100: readonly [number, number, number] };
export type ModelKey = "bp" | "irWatch" | "irWeight" | "irLabs";

export const MODELS: Record<ModelKey, SignalModel> = {
  bp: { intercept: -5.5834, coef: { age: 0.06661, female: -0.24415, rhr: 0.02952, lnHrv: -0.32636, kSteps: -0.05443, bedSdH: 0.29533 }, cuts: [-2.1743, -1.254], per100: [5, 17, 35] },
  irWatch: { intercept: -0.6437, coef: { age: 0.00539, female: -0.16372, rhr: 0.02776, kSteps: -0.04873, bedH: -0.0517 }, cuts: [0.4703, 0.7459], per100: [9, 23, 41] },
  irWeight: { intercept: -1.9013, coef: { age: 0.00616, female: -0.20905, rhr: 0.02087, kSteps: -0.03021, bedH: -0.01826, bmi: 0.04515 }, cuts: [0.3957, 0.7463], per100: [6, 18, 49] },
  irLabs: { intercept: -12.3505, coef: { age: -0.00201, female: 0.01497, rhr: 0.01177, kSteps: -0.01582, bedH: -0.02305, bmi: 0.03042, lnGlucose: 2.47615, lnTg: 0.3321, lnHdl: -0.24954 }, cuts: [0.3447, 0.7943], per100: [1, 16, 56] },
};

/** The sample variance; 0 for a single value. */
const varianceOf = (xs: number[]) => {
  const m = mean(xs);
  return xs.length > 1 ? xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1) : 0;
};

/** A stretch of days as the formulas read it. */
export function watchValues(days: readonly WatchDay[]): Record<WatchFeature, number> {
  const bed = days.map((d) => d.bedH);
  return {
    rhr: mean(days.map((d) => d.rhr)),
    lnHrv: Math.log(mean(days.map((d) => d.hrv))),
    kSteps: mean(days.map((d) => d.steps)) / 1000,
    bedH: mean(bed),
    bedSdH: Math.sqrt(varianceOf(bed)),
  };
}

/** The formula's score. Every input it names must be there. */
export function scoreOf(model: SignalModel, x: Values): number {
  let s = model.intercept;
  for (const [f, b] of Object.entries(model.coef) as [Feature, number][]) s += b * (x[f] ?? NaN);
  return s;
}

/**
 * The variance of a stretch's score from its days' own scatter: each day's pull on the score (the formula's slope at the
 * stretch's values, so inputs that move together count together), over the number of days. In closed form rather than by
 * resampling, as the Health tab works it out on every open.
 */
function scoreVariance({ coef: c }: SignalModel, days: readonly WatchDay[], v: Record<WatchFeature, number>): number {
  const pulls = days.map(
    (d) =>
      (c.rhr ?? 0) * d.rhr +
      ((c.lnHrv ?? 0) * d.hrv) / Math.exp(v.lnHrv) +
      ((c.kSteps ?? 0) * d.steps) / 1000 +
      (c.bedH ?? 0) * d.bedH +
      ((c.bedSdH ?? 0) * (d.bedH - v.bedH) ** 2) / (2 * v.bedSdH || 1),
  );
  return varianceOf(pulls) / days.length;
}

/** One input's share of a change: its value in both stretches and what the difference did to the score. */
export type SignalPart = { feature: WatchFeature | "bmi"; now: number; before: number; effect: number };
export type SignalLevel = "higher" | "same" | "lower";
/** `change` is a share: +0.2 is a fifth more odds of high blood pressure (bp) or a fifth higher HOMA-IR (ir). */
export type SignalChange = { level: SignalLevel; change: number; parts: SignalPart[] };

/**
 * The month against the months before it, on the watch's values and, where the formula takes it, BMI (pass both or use a
 * formula without it). Age and sex are the same on both sides and drop out. "higher" or "lower" needs the change to reach
 * `minChange` and `minErrors`. `parts` come strongest first.
 */
export function signalChange(kind: SignalKind, model: SignalModel, now: readonly WatchDay[], before: readonly WatchDay[], bmi: { now: number; before: number } | null): SignalChange {
  const a = watchValues(now);
  const b = watchValues(before);
  const sides: [SignalPart["feature"], number, number][] = (Object.keys(a) as WatchFeature[]).map((f) => [f, a[f], b[f]]);
  if (bmi) sides.push(["bmi", bmi.now, bmi.before]);
  const parts = sides.flatMap(([feature, x, y]): SignalPart[] => {
    const c = model.coef[feature];
    return c === undefined ? [] : [{ feature, now: x, before: y, effect: c * (x - y) }];
  });
  const d = parts.reduce((s, p) => s + p.effect, 0);
  const error = Math.sqrt(scoreVariance(model, now, a) + scoreVariance(model, before, b));
  const moved = Math.abs(d) >= Math.log(1 + watchSignalsConfig.minChange[kind]) && Math.abs(d) > watchSignalsConfig.minErrors * error;
  return { level: !moved ? "same" : d > 0 ? "higher" : "lower", change: Math.exp(d) - 1, parts: parts.sort((x, y) => Math.abs(y.effect) - Math.abs(x.effect)) };
}

/** Which third of the study's people the score falls in (0 lowest), and how many in 100 of them had the condition. */
export function signalThird(model: SignalModel, x: Values): { third: 0 | 1 | 2; per100: number } {
  const s = scoreOf(model, x);
  const third = s < model.cuts[0] ? 0 : s < model.cuts[1] ? 1 : 2;
  return { third, per100: model.per100[third] };
}
