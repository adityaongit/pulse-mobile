// Fits the watch-signal formulas (src/core/algorithms/watchSignals.ts, docs/algorithms/watch-signals.md) on Google's open
// WEAR-ME file, checks each against its gate on people the formula hadn't seen, and prints the MODELS table to paste.
// Two more checks follow: how often a person whose habits don't change would be told they did (`minChange` and
// `minErrors`), and what the blood pressure signal is worth in mmHg. Run by hand when a formula changes; the docs' tables
// and the (i) texts in watchSignals.json quote its numbers, so change them with it. The file holds one row per
// participant: keep it outside the repo.
//
//   tsx scripts/fitWatchSignals.ts <rows.json>
//
// <rows.json>: insulin_resistance_prediction/data/ir_prediction_data.pq from github.com/Google-Health/consumer-health-research
// (Apache-2.0), as a JSON array with the file's own column names.
import fs from "node:fs";
import { mulberry32 } from "../src/core/algorithms/journalImpact";
import { MODELS, scoreOf, signalChange, watchSignalsConfig, type Feature, type ModelKey, type SignalKind, type SignalModel, type Values, type WatchDay } from "../src/core/algorithms/watchSignals";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => sum(xs) / xs.length;
const quantile = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.floor(q * xs.length)];

/** Solves A·x = b by elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    [M[i], M[p]] = [M[p], M[i]];
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const f = M[k][i] / M[i][i];
      for (let q = i; q <= n; q++) M[k][q] -= f * M[i][q];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

export type Fit = { intercept: number; coef: number[] };
export const predict = (f: Fit, x: number[]) => f.intercept + sum(x.map((v, j) => v * f.coef[j]));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** Ridge regression, linear or logistic, on standardised columns; the coefficients come back in the columns' own units. */
export function fit(X: number[][], y: number[], logistic: boolean, ridge = 1): Fit {
  const p = X[0].length;
  const mu = Array.from({ length: p }, (_, j) => mean(X.map((r) => r[j])));
  const sd = mu.map((m, j) => Math.sqrt(mean(X.map((r) => (r[j] - m) ** 2))) || 1);
  const Z = X.map((r) => [1, ...r.map((v, j) => (v - mu[j]) / sd[j])]);
  let b = new Array<number>(p + 1).fill(0);
  // Newton steps: the linear case lands on the first.
  for (let it = 0; it < (logistic ? 50 : 1); it++) {
    const A = b.map(() => new Array<number>(p + 1).fill(0));
    const g = new Array<number>(p + 1).fill(0);
    Z.forEach((z, i) => {
      const eta = sum(z.map((v, j) => v * b[j]));
      const m = logistic ? sigmoid(eta) : eta;
      const w = logistic ? m * (1 - m) : 1;
      for (let j = 0; j <= p; j++) {
        g[j] += z[j] * (y[i] - m);
        for (let k = 0; k <= p; k++) A[j][k] += w * z[j] * z[k];
      }
    });
    for (let j = 1; j <= p; j++) {
      A[j][j] += ridge;
      g[j] -= ridge * b[j];
    }
    const step = solve(A, g);
    b = b.map((v, j) => v + step[j]);
    if (Math.max(...step.map(Math.abs)) < 1e-10) break;
  }
  const coef = b.slice(1).map((v, j) => v / sd[j]);
  return { intercept: b[0] - sum(coef.map((c, j) => c * mu[j])), coef };
}

/** The chance a person with the condition scores above one without it; ties count half. */
export function auroc(score: number[], has: boolean[]): number {
  const s = score.map((v, i) => ({ v, has: has[i] })).sort((a, b) => a.v - b.v);
  let rankSum = 0;
  for (let i = 0; i < s.length; ) {
    let j = i;
    while (j < s.length && s[j].v === s[i].v) j++;
    for (let k = i; k < j; k++) if (s[k].has) rankSum += (i + j + 1) / 2;
    i = j;
  }
  const pos = has.filter(Boolean).length;
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * (has.length - pos));
}

/** Every person's score from formulas that never saw them, once per shuffle of a 5-fold split. */
export function outOfFold(X: number[][], y: number[], logistic: boolean, repeats = 20, folds = 5): number[][] {
  return Array.from({ length: repeats }, (_, r) => {
    const next = mulberry32(r + 1);
    const order = X.map((_x, i) => ({ i, k: next() })).sort((a, b) => a.k - b.k).map((o) => o.i);
    const out = new Array<number>(X.length);
    for (let f = 0; f < folds; f++) {
      const test = new Set(order.filter((_i, n) => n % folds === f));
      const train = order.filter((i) => !test.has(i));
      const m = fit(train.map((i) => X[i]), train.map((i) => y[i]), logistic);
      for (const i of test) out[i] = predict(m, X[i]);
    }
    return out;
  });
}

const r2 = (pred: number[], y: number[]) => 1 - sum(y.map((v, i) => (v - pred[i]) ** 2)) / sum(y.map((v) => (v - mean(y)) ** 2));
const logLik = (m: Fit, X: number[][], y: number[]) => sum(X.map((x, i) => Math.log(y[i] ? sigmoid(predict(m, x)) : 1 - sigmoid(predict(m, x)))));
/** P(χ² > x) for an even number of degrees of freedom. */
export function chi2Tail(x: number, df: number): number {
  let term = 1;
  let total = 1;
  for (let k = 1; k < df / 2; k++) total += term *= x / 2 / k;
  return Math.exp(-x / 2) * total;
}

type Row = Record<string, string | number | boolean | null>;
type Person = { x: Required<Values>; row: Row };

/** One participant as the formulas read them: the file's minutes, steps and milliseconds in the units of `Feature`. */
export function person(row: Row): Person {
  const n = (k: string) => Number(row[k] ?? NaN);
  return {
    row,
    x: {
      age: n("age"),
      // The app's profile knows male and female only; everyone else in the file sits between the two.
      female: row.sex === "Female" ? 1 : row.sex === "Male" ? 0 : 0.5,
      rhr: n("RHR_FreeLiving_mean"),
      lnHrv: n("HRV_FreeLiving_mean") > 0 ? Math.log(n("HRV_FreeLiving_mean")) : NaN,
      kSteps: n("STEPS_Daily_mean") / 1000,
      bedH: n("SLEEP_Duration_mean") / 60,
      bedSdH: n("SLEEP_Duration_std") / 60,
      bmi: n("bmi"),
      lnGlucose: Math.log(n("glucose")),
      lnTg: Math.log(n("triglycerides")),
      lnHdl: Math.log(n("hdl")),
    },
  };
}

const PROFILE: Feature[] = ["age", "female"];
const WATCH: Feature[] = ["rhr", "lnHrv", "kSteps", "bedH", "bedSdH"];
/** The signs each formula must have to be used: what the physiology and the other Fitbit studies say. */
const SIGNS: Record<"bp" | "ir", Values> = { bp: { rhr: 1, lnHrv: -1, kSteps: -1, bedSdH: 1 }, ir: { rhr: 1, kSteps: -1 } };
const GATE: Record<ModelKey, number> = { bp: 0.7, irWatch: 0.62, irWeight: 0.68, irLabs: 0.76 };
const round = (v: number, d = 4) => Number(v.toFixed(d));

/** Fits one formula, prints how well it does, and returns it. `as` names a variant that isn't used: `extra` inputs, or fewer people. */
function study(key: ModelKey, all: Person[], as: string = key, extra: Feature[] = []): SignalModel {
  const bp = key === "bp";
  const features = [...(Object.keys(MODELS[key].coef) as Feature[]), ...extra];
  const watch = features.filter((f) => WATCH.includes(f));
  const base = features.filter((f) => !watch.includes(f));
  const people = all.filter((p) => features.every((f) => Number.isFinite(p.x[f])));
  const rowsOf = (fs: Feature[]) => people.map((p) => fs.map((f) => p.x[f]));
  const has = people.map((p) => (bp ? p.row.hypertension === true : Number(p.row.homa_ir) > 2.9));
  const y = people.map((p, i) => (bp ? Number(has[i]) : Math.log(Number(p.row.homa_ir))));

  const X = rowsOf(features);
  const final = fit(X, y, bp);
  const folds = outOfFold(X, y, bp);
  const baseFolds = outOfFold(rowsOf(base), y, bp);
  const auc = mean(folds.map((s) => auroc(s, has)));
  const baseAuc = mean(baseFolds.map((s) => auroc(s, has)));
  const profileAuc = mean(outOfFold(rowsOf(PROFILE), y, bp).map((s) => auroc(s, has)));

  console.log(`\n=== ${as}: ${people.length} people, ${has.filter(Boolean).length} with the condition`);
  console.log(`AUROC ${auc.toFixed(3)} | without the watch (${base.join(", ")}) ${baseAuc.toFixed(3)} | age and sex only ${profileAuc.toFixed(3)}`);
  let added: boolean;
  if (bp) {
    const lr = 2 * (logLik(fit(X, y, true, 0), X, y) - logLik(fit(rowsOf(base), y, true, 0), rowsOf(base), y));
    const p = chi2Tail(lr, watch.length);
    added = p < 0.01;
    console.log(`the watch's ${watch.length} inputs: likelihood ratio ${lr.toFixed(1)}, p = ${p.toExponential(1)}`);
  } else {
    const full = mean(folds.map((s) => r2(s, y)));
    const less = mean(baseFolds.map((s) => r2(s, y)));
    added = full - less >= 0.02;
    console.log(`R² of ln(HOMA-IR) ${full.toFixed(3)} | without the watch ${less.toFixed(3)} | gain ${(full - less).toFixed(3)}`);
  }
  const sd = features.map((_f, j) => Math.sqrt(mean(X.map((r) => (r[j] - mean(X.map((q) => q[j]))) ** 2))));
  features.forEach((f, j) => console.log(`  ${f.padEnd(10)} ${round(final.coef[j], 5).toString().padStart(9)} per unit, ${round(final.coef[j] * sd[j], 3)} per SD (${round(sd[j], 2)})`));
  const signs = Object.entries(SIGNS[bp ? "bp" : "ir"]).every(([f, s]) => Math.sign(final.coef[features.indexOf(f as Feature)]) === s);

  // Thirds by the final formula's own score; how many in each had the condition comes from the unseen scores.
  const scores = X.map((x) => predict(final, x));
  const cuts = [quantile(scores, 1 / 3), quantile(scores, 2 / 3)];
  const per100 = [0, 1, 2].map((t) =>
    mean(
      folds.map((s) => {
        const c = [quantile(s, 1 / 3), quantile(s, 2 / 3)];
        const inThird = s.map((v) => (v < c[0] ? 0 : v < c[1] ? 1 : 2) === t);
        return (100 * has.filter((h, i) => h && inThird[i]).length) / inThird.filter(Boolean).length;
      }),
    ),
  );
  console.log(`thirds at ${cuts.map((c) => c.toFixed(3)).join(" and ")}: ${per100.map((v) => v.toFixed(0)).join(", ")} in 100`);

  const groups: [string, (p: Person) => boolean][] = [
    ["women", (p) => p.row.sex === "Female"],
    ["men", (p) => p.row.sex === "Male"],
    ["under 45", (p) => p.x.age < 45],
    ["45 and over", (p) => p.x.age >= 45],
    ["BMI under 30", (p) => p.x.bmi < 30],
    ["BMI 30 and over", (p) => p.x.bmi >= 30],
    ...["white", "hispanic", "black"].map((e): [string, (p: Person) => boolean] => [e, (p) => p.row.ethnicity === e]),
  ];
  for (const [name, test] of groups) {
    const idx = people.flatMap((p, i) => (test(p) ? [i] : []));
    const n = idx.filter((i) => has[i]).length;
    const of = (f: number[][]) => mean(f.map((s) => auroc(idx.map((i) => s[i]), idx.map((i) => has[i])))).toFixed(3);
    console.log(`  ${name.padEnd(16)} n ${String(idx.length).padStart(4)}, ${String(n).padStart(3)} with it: AUROC ${of(folds)} (without the watch ${of(baseFolds)})`);
  }
  const pass = auc >= GATE[key] && added && signs;
  if (as === key) console.log(`gate: AUROC ≥ ${GATE[key]} ${auc >= GATE[key] ? "yes" : "NO"}, watch adds ${added ? "yes" : "NO"}, signs ${signs ? "yes" : "NO"} → ${pass ? "PASS" : "FAIL"}`);
  return {
    intercept: round(final.intercept),
    coef: Object.fromEntries(features.map((f, j) => [f, round(final.coef[j], 5)])),
    cuts: [round(cuts[0]), round(cuts[1])],
    per100: [Math.round(per100[0]), Math.round(per100[1]), Math.round(per100[2])],
  };
}

/**
 * Months called changed for people whose habits don't change: `before` days then `now` more, each value around the
 * person's own mean with their own daily SD, `carry` of one day's deviation left in the next. Everyone ten times over, so
 * the share holds still to about a point.
 */
function steadyMonths(kind: SignalKind, model: SignalModel, people: Person[], now: number, before: number, carry: number): number {
  const next = mulberry32(7);
  const noise = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const measured = people.filter((p) => ["RHR_FreeLiving", "HRV_FreeLiving", "STEPS_Daily", "SLEEP_Duration"].every((k) => Number(p.row[`${k}_mean`]) > 0 && Number(p.row[`${k}_std`]) > 0));
  const some = Array.from({ length: 10 }, () => measured).flat();
  let changed = 0;
  for (const p of some) {
    const v = (k: string) => Number(p.row[k]);
    const e = [0, 0, 0, 0].map(noise);
    const days = Array.from({ length: before + now }, (): WatchDay => {
      for (let k = 0; k < 4; k++) e[k] = carry * e[k] + Math.sqrt(1 - carry * carry) * noise();
      return {
        rhr: v("RHR_FreeLiving_mean") + e[0] * v("RHR_FreeLiving_std"),
        hrv: Math.max(5, v("HRV_FreeLiving_mean") + e[1] * v("HRV_FreeLiving_std")),
        steps: Math.max(watchSignalsConfig.minSteps, v("STEPS_Daily_mean") + e[2] * v("STEPS_Daily_std")),
        bedH: Math.max(1, (v("SLEEP_Duration_mean") + e[3] * v("SLEEP_Duration_std")) / 60),
      };
    });
    if (signalChange(kind, model, days.slice(before), days.slice(0, before), null).level !== "same") changed++;
  }
  return changed / some.length;
}

/** Reported systolic pressure against the formula's watch part, after age and sex, in people on no medicine that moves it. */
function pressure(model: SignalModel, people: Person[]) {
  const ps = people.filter((p) => {
    const sys = Number(p.row.systolic_bp ?? NaN);
    return sys >= 80 && sys <= 220 && /past (week|month)/i.test(String(p.row.blood_pressure_date)) && !/blood pressure|heart/i.test(String(p.row.medications)) && Number.isFinite(p.x.lnHrv);
  });
  const y = ps.map((p) => Number(p.row.systolic_bp));
  const part = (p: Person) => scoreOf(model, { ...p.x, age: 0, female: 0 }) - model.intercept;
  const error = (X: number[][]) => {
    const m = fit(X, y, false, 0);
    return { slope: m.coef.at(-1)!, sse: sum(y.map((v, i) => (v - predict(m, X[i])) ** 2)) };
  };
  const without = error(ps.map((p) => [p.x.age, p.x.female]));
  const withIt = error(ps.map((p) => [p.x.age, p.x.female, part(p)]));
  const t = Math.sqrt((without.sse - withIt.sse) / (withIt.sse / (y.length - 4)));
  const smallest = Math.log(1 + watchSignalsConfig.minChange.bp);
  console.log(`\nreported systolic pressure, ${y.length} people: ${withIt.slope.toFixed(2)} mmHg per unit of the score (t ${t.toFixed(1)}); the smallest change shown is ${(withIt.slope * smallest).toFixed(1)} mmHg`);
}

function main(file: string) {
  const rows = JSON.parse(fs.readFileSync(file, "utf8")) as Row[];
  const takes = (p: Person, what: RegExp) => what.test(`${p.row.medications},${p.row.diabetes_medications}`);
  // Beta blockers slow the heart, so resting heart rate no longer says what it does in everyone else.
  const people = rows.map(person).filter((p) => !takes(p, /beta blocker/i));
  console.log(`${rows.length} people, ${rows.length - people.length} on beta blockers left out`);
  // Injected insulin reaches the blood test, so HOMA-IR isn't a measure of resistance there.
  const ir = people.filter((p) => !takes(p, /insulin/i));
  console.log(`${people.length - ir.length} more on insulin left out of the insulin formulas`);
  const models = Object.fromEntries((Object.keys(MODELS) as ModelKey[]).map((key) => [key, study(key, key === "bp" ? people : ir)])) as Record<ModelKey, SignalModel>;

  // Steps and resting heart rate follow body weight too: the blood pressure formula with BMI in it, and in leaner people.
  study("bp", people, "bp with BMI", ["bmi"]);
  study("bp", people.filter((p) => p.x.bmi < 30), "bp, BMI under 30");

  console.log("\nmonths called changed when nothing does, with 0, 0.3 and 0.6 of a day's deviation carried over:");
  const { monthDays, beforeDays } = watchSignalsConfig;
  for (const [kind, key] of [["bp", "bp"], ["ir", "irWatch"]] as const) {
    for (const [now, before] of [[30, 90], [monthDays, 90], [monthDays, beforeDays]]) {
      console.log(`  ${kind}, ${now} days against ${before}: ${[0, 0.3, 0.6].map((c) => `${(100 * steadyMonths(kind, models[key], people, now, before, c)).toFixed(0)} %`).join(", ")}`);
    }
  }
  pressure(models.bp, people);

  const row = (m: SignalModel) => `{ intercept: ${m.intercept}, coef: { ${Object.entries(m.coef).map(([f, b]) => `${f}: ${b}`).join(", ")} }, cuts: [${m.cuts.join(", ")}], per100: [${m.per100.join(", ")}] }`;
  console.log(`\nexport const MODELS: Record<ModelKey, SignalModel> = {\n${Object.entries(models).map(([k, m]) => `  ${k}: ${row(m)},`).join("\n")}\n};`);
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/fitWatchSignals.ts")) {
  if (!process.argv[2]) throw new Error("usage: tsx scripts/fitWatchSignals.ts <rows.json>");
  main(process.argv[2]);
}
