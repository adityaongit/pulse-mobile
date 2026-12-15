// The watch signals (docs/algorithms/watch-signals.md) as the pages show them: the days the watch measured in full, the
// latest month with enough of them against the three before it, the days the next one still needs, and where the month
// sits among the study's people. Pulse-only. Worked out when a page opens, nothing is stored; a month reads its own days
// and earlier ones, never later.
import { bmiOf } from "@/core/algorithms/metabolic";
import { mean } from "@/core/engine/math";
import { MODELS, scoreOf, signalChange, signalThird, watchSignalsConfig, watchValues, type ModelKey, type SignalKind, type SignalLevel, type SignalPart, type WatchDay } from "@/core/algorithms/watchSignals";
import type { Profile } from "@/data/types";
import { addMonths, monthOf } from "@/lib/calendar";
import { addDays, fractionalYears } from "@/lib/time";
import { HEALTHSPAN_MIN_HR_MINUTES } from "@/pipeline/scores";
import { finite, loadDays, type DayRow } from "./common";
import type { QueryCtx } from "./ctx";
import { panelValues, type LabPanel } from "./labs";

const YEAR = 12;

/** One input as shown (bpm, ms, steps a day, hours, kg), in the month and over the months before; `up` when its change pushed the signal up. */
export type SignalInput = { key: "rhr" | "hrv" | "steps" | "bedH" | "bedSdH" | "weight"; now: number; before: number; up: boolean };

export type WatchSignalVM = {
  kind: SignalKind;
  /** The month shown: this one once it has enough full days, else the last one; this one while neither has. */
  month: string;
  /** It is this month, still being measured. */
  soFar: boolean;
  /** The first and the last of the months it is set against. */
  from: string;
  to: string;
  /** Full days in the month, and in those months together. */
  days: number;
  daysBefore: number;
  /** The month against those months; null until both have enough full days. */
  level: SignalLevel | null;
  /**
   * What the next level waits for. `month`: the first that can have one if every day from today on is a full one, `day`
   * when it would show, `toGo` the days until then (0 once this month has its level). `have`: the full days counted
   * towards it, that month's own and, with no level yet, those of the three before it too.
   */
  next: { month: string; day: string; have: number; toGo: number };
  /** What went into the level, the input that moved it most first. */
  inputs: SignalInput[];
  /** Blood pressure only, where weight isn't an input but counts: kg in the month and over those months; null unless weighed in both. */
  weight: { now: number; before: number } | null;
  /** The month among the study's people; null without enough full days, or outside the study's ages. */
  study: { third: 0 | 1 | 2; per100: number; model: ModelKey; panelDay: string | null } | null;
  /** The watch's own part of the score, 12 months ending with the one shown, oldest first; null for a month short of days. */
  history: (number | null)[];
};

/** The first day to load for a signal at `today`: `months` back from last month, which is shown while this one is short. */
export const signalsFrom = (today: string, months = YEAR) => `${addMonths(monthOf(today), -months)}-01`;

/** The months a month is set against, oldest first. */
const monthsBefore = (month: string) => Array.from({ length: watchSignalsConfig.beforeMonths }, (_, i) => addMonths(month, i - watchSignalsConfig.beforeMonths));

/**
 * A day the watch measured in full: worn 12 hours (Pulse Age's rule), 100 steps, and all four values. The resting heart
 * rate is Fitbit's own, which the formulas were fitted on. Pulse's estimate from the night, which `DayRow.rhr` falls back
 * to, reads several bpm lower: days passing from one to the other would look like a change in the person.
 */
function fullDay(r: DayRow): WatchDay | null {
  const worn = r.s1 ? r.s1.hrMinutesAm + r.s1.hrMinutesPm : 0;
  const rhr = r.metrics?.rhrBpm;
  const hrv = r.metrics?.hrvMs;
  const steps = r.metrics?.steps;
  const bedMin = r.sleep?.main?.inBedMin;
  if (worn < HEALTHSPAN_MIN_HR_MINUTES || !finite(steps) || steps < watchSignalsConfig.minSteps) return null;
  if (!finite(rhr) || !finite(hrv) || hrv <= 0 || !finite(bedMin) || bedMin <= 0) return null;
  return { rhr, hrv, steps, bedH: bedMin / 60 };
}

/** The first month that can get a level if every day from today on is a full one, and the days until it does (75 at most). */
function firstLevel(daysIn: (month: string) => number, today: string) {
  const { monthDays, beforeDays } = watchSignalsConfig;
  const added = new Map<string, number>();
  const full = (m: string) => daysIn(m) + (added.get(m) ?? 0);
  for (let toGo = 1; ; toGo++) {
    const month = monthOf(addDays(today, toGo - 1));
    added.set(month, (added.get(month) ?? 0) + 1);
    if (full(month) >= monthDays && monthsBefore(month).reduce((n, m) => n + full(m), 0) >= beforeDays) return { month, toGo };
  }
}

/** The newest fasting panel with glucose, triglycerides and HDL drawn in the 12 months up to the end of `month`. */
function fastingPanel(panels: LabPanel[], month: string) {
  for (const p of panels) {
    const drawn = monthOf(p.day);
    if (!p.data.fasting || drawn > month || drawn <= addMonths(month, -YEAR)) continue;
    const v = panelValues(p);
    if (v.glucose > 0 && v.triglycerides > 0 && v.hdl > 0) return { day: p.day, values: { lnGlucose: Math.log(v.glucose), lnTg: Math.log(v.triglycerides), lnHdl: Math.log(v.hdl) } };
  }
  return null;
}

const UNSCALED = { rhr: (v: number) => v, lnHrv: Math.exp, kSteps: (v: number) => v * 1000, bedH: (v: number) => v, bedSdH: (v: number) => v } as const;
const INPUT = { rhr: "rhr", lnHrv: "hrv", kSteps: "steps", bedH: "bedH", bedSdH: "bedSdH" } as const;

/** A signal from loaded days (`signalsFrom` on); `panels`, newest first, sharpen insulin resistance's place in the study. */
export function watchSignal(kind: SignalKind, rows: Map<string, DayRow>, profile: Pick<Profile, "birthDate" | "sex" | "heightCm">, today: string, panels: LabPanel[] = []): WatchSignalVM {
  const { monthDays, beforeDays, ages } = watchSignalsConfig;
  const full = new Map<string, WatchDay[]>();
  const weights = new Map<string, number[]>();
  for (const r of rows.values()) {
    const m = monthOf(r.day);
    // Today isn't over: its steps and wear are still growing.
    const d = r.day < today ? fullDay(r) : null;
    if (d) full.set(m, [...(full.get(m) ?? []), d]);
    const kg = r.metrics?.weightKg;
    if (finite(kg) && kg > 0) weights.set(m, [...(weights.get(m) ?? []), kg]);
  }
  const daysOf = (m: string) => full.get(m) ?? [];

  const current = monthOf(today);
  const last = addMonths(current, -1);
  const month = daysOf(current).length < monthDays && daysOf(last).length >= monthDays ? last : current;
  const earlier = monthsBefore(month);
  const now = daysOf(month);
  const before = earlier.flatMap(daysOf);
  const enough = now.length >= monthDays;

  const { heightCm } = profile;
  const kgBefore = earlier.flatMap((m) => weights.get(m) ?? []);
  const kg = { now: mean(weights.get(month) ?? []), before: mean(kgBefore) };
  const weight = kg.now !== null && kg.before !== null ? { now: kg.now, before: kg.before } : null;

  const watchModel = MODELS[kind === "bp" ? "bp" : "irWatch"];
  const byWeight = kind === "ir" && weight && heightCm ? { now: bmiOf(weight.now, heightCm), before: bmiOf(weight.before, heightCm) } : null;
  const change = enough && before.length >= beforeDays ? signalChange(kind, byWeight ? MODELS.irWeight : watchModel, now, before, byWeight) : null;
  const shown = (p: SignalPart): SignalInput => {
    const up = p.effect > 0;
    if (p.feature === "bmi") return { key: "weight", ...weight!, up };
    return { key: INPUT[p.feature], now: UNSCALED[p.feature](p.now), before: UNSCALED[p.feature](p.before), up };
  };

  const next = change && month === current ? { month, toGo: 0 } : firstLevel((m) => daysOf(m).length, today);
  const counted = change ? [next.month] : [...monthsBefore(next.month), next.month];

  let study: WatchSignalVM["study"] = null;
  const monthEnd = addDays(`${addMonths(month, 1)}-01`, -1);
  const age = fractionalYears(profile.birthDate, monthEnd < today ? monthEnd : today);
  if (enough && Math.floor(age) >= ages[0] && Math.floor(age) <= ages[1]) {
    // The month's weight, else the latest one in the months before it.
    const latestKg = kg.now ?? kgBefore.at(-1);
    const bmi = latestKg && heightCm ? bmiOf(latestKg, heightCm) : null;
    const panel = bmi === null ? null : fastingPanel(panels, month);
    const model: ModelKey = kind === "bp" ? "bp" : bmi === null ? "irWatch" : panel ? "irLabs" : "irWeight";
    const x = { ...watchValues(now), age, female: profile.sex === "female" ? 1 : 0, ...(bmi !== null && { bmi }), ...panel?.values };
    study = { ...signalThird(MODELS[model], x), model, panelDay: model === "irLabs" ? panel!.day : null };
  }

  return {
    kind,
    month,
    soFar: month === current,
    from: earlier[0],
    to: earlier.at(-1)!,
    days: now.length,
    daysBefore: before.length,
    level: change?.level ?? null,
    next: { ...next, day: addDays(today, next.toGo), have: counted.flatMap(daysOf).length },
    inputs: change?.parts.map(shown) ?? [],
    weight: kind === "bp" ? weight : null,
    study,
    // Age and sex are left out, so the line shows the watch's values alone and not the year's ageing.
    history: Array.from({ length: YEAR }, (_, i) => {
      const days = daysOf(addMonths(month, i - YEAR + 1));
      return days.length >= monthDays ? scoreOf(watchModel, { ...watchValues(days), age: 0, female: 0 }) : null;
    }),
  };
}

/** A signal on the Health tab: its level, and the full days the next one has and needs. */
export type SignalSummary = Pick<WatchSignalVM, "level" | "month" | "soFar" | "next">;
export type SignalLevels = Record<SignalKind, SignalSummary | null>;

/** Both signals for the Health tab, null without one full day to count: it loads only the month shown and the three before it. */
export async function getSignalLevels(ctx: QueryCtx): Promise<SignalLevels> {
  const rows = await loadDays(ctx, signalsFrom(ctx.today, 1 + watchSignalsConfig.beforeMonths), ctx.today);
  const of = (kind: SignalKind) => {
    const { level, month, soFar, next } = watchSignal(kind, rows, ctx.profile, ctx.today);
    return level || next.have > 0 ? { level, month, soFar, next } : null;
  };
  return { bp: of("bp"), ir: of("ir") };
}
