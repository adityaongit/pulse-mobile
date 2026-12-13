// Cycle (Health › Cycle, `/health/cycle`): periods and ovulation tests logged in Pulse or read from Health Connect, made
// into cycles (src/core/algorithms/cycle.ts), with the person's own statistics, the next period's window, today's phase,
// and each phase's usual resting HR, HRV, skin temperature, breathing rate, Recovery and Sleep Performance from their
// earlier cycles. Female profiles only, as the log shows cycle entries. Pulse-only; docs/algorithms/cycle.md.
import { cycleHistory, cycleOn, daysBetween, periodsOf, phaseOf, type Cycle, type CycleStats, type Ovulation, type Phase, type Prediction } from "@/core/algorithms/cycle";
import type { LoggedEntryRow } from "@/data/store";
import { addDays } from "@/lib/time";
import { finite, loadDays, type DayRow } from "./common";
import type { QueryCtx } from "./ctx";
import type { LogData } from "./log";

export const CYCLE_METRICS = ["rhr", "hrv", "temp", "resp", "recovery", "sleep"] as const;
export type CycleMetric = (typeof CYCLE_METRICS)[number];
export const PHASES: readonly Phase[] = ["menstrual", "follicular", "ovulation", "luteal"];
/** A phase's usual value needs this many readings from this many earlier cycles. */
export const NORM_MIN = { values: 5, cycles: 2 } as const;
/** Cycles whose days are read for the phase norms (the newest completed ones). */
const NORM_CYCLES = 12;
const LH_POSITIVE = new Set(["POSITIVE", "LUTEINIZING_HORMONE_SURGE"]);

export type Norm = { mean: number; n: number; cycles: number };
export type CycleRow = Pick<Cycle, "start" | "length" | "periodDays" | "counted" | "ovulation" | "shift">;

export type CycleVM = {
  show: boolean;
  today: string;
  /** The running cycle (null without a period in the last 60 days). */
  current: { start: string; day: number; phase: Phase | null; ovulation: Ovulation | null } | null;
  prediction: Prediction | null;
  /** Days past the prediction's late bound with no new period logged. */
  late: number;
  stats: CycleStats | null;
  /** Completed cycles inside the statistics' bounds. */
  completed: number;
  luteal: { days: number; own: boolean };
  /** Newest first, at most 12. */
  cycles: CycleRow[];
  norms: Record<CycleMetric, Partial<Record<Phase, Norm>>>;
  /** The latest night's values (today's row). */
  todayValues: Record<CycleMetric, number | null>;
  /** Periods logged at all (spotting aside). */
  periods: number;
};

const valueOf: Record<CycleMetric, (r: DayRow) => number | null | undefined> = {
  rhr: (r) => r.rhr,
  hrv: (r) => r.metrics?.hrvMs,
  temp: (r) => (finite(r.metrics?.nightlyTempC) && finite(r.metrics?.tempBaselineC) ? r.metrics.nightlyTempC - r.metrics.tempBaselineC : null),
  resp: (r) => r.metrics?.respBpm,
  recovery: (r) => r.recovery?.value,
  sleep: (r) => r.sleep?.performance,
};

const emptyNorms = () => Object.fromEntries(CYCLE_METRICS.map((m) => [m, {}])) as CycleVM["norms"];
const emptyValues = () => Object.fromEntries(CYCLE_METRICS.map((m) => [m, null])) as CycleVM["todayValues"];

/** Cycle entries: bleeding (spotting aside) and positive LH tests, as days. */
function signsOf(rows: LoggedEntryRow[]) {
  const bleeds: { start: string; end: string }[] = [];
  const lhPositive: string[] = [];
  for (const e of rows) {
    if (e.type === "menstrual-period") {
      const p = e.data as LogData["menstrual-period"];
      if (!p.spotting && p.start && p.end) bleeds.push({ start: p.start, end: p.end });
    } else if (e.type === "ovulation-test" && LH_POSITIVE.has((e.data as LogData["ovulation-test"]).result)) lhPositive.push(e.day);
  }
  return { bleeds, lhPositive };
}

export async function getCycle(ctx: QueryCtx): Promise<CycleVM> {
  const today = ctx.today;
  const base: CycleVM = { show: ctx.profile.sex === "female", today, current: null, prediction: null, late: 0, stats: null, completed: 0, luteal: { days: 0, own: false }, cycles: [], norms: emptyNorms(), todayValues: emptyValues(), periods: 0 };
  if (!base.show) return base;
  const { bleeds, lhPositive } = signsOf(await ctx.store.loggedEntriesOf(["menstrual-period", "ovulation-test"]));
  const periods = periodsOf(bleeds).filter((p) => p.start <= today);
  if (!periods.length) return base;

  // Days read: from the start of the 13th-newest period (12 completed cycles and the running one).
  const from = periods[Math.max(0, periods.length - 1 - NORM_CYCLES)].start;
  const rows = await loadDays(ctx, from, today);
  const temps = new Map<string, number>();
  for (const [d, r] of rows) if (finite(r.metrics?.nightlyTempC)) temps.set(d, r.metrics.nightlyTempC);
  const h = cycleHistory(periods, { lhPositive, temps }, today);

  const last = h.cycles[h.cycles.length - 1];
  const day = daysBetween(last.start, today) + 1;
  const current = day <= 60 ? { start: last.start, day, phase: phaseOf(last, today), ovulation: last.ovulation } : null;

  // Each phase's usual values from the completed cycles (the running one is today's, not the norm).
  const acc = Object.fromEntries(CYCLE_METRICS.map((m) => [m, Object.fromEntries(PHASES.map((p) => [p, { sum: 0, n: 0, cycles: new Set<string>() }]))])) as Record<CycleMetric, Record<Phase, { sum: number; n: number; cycles: Set<string> }>>;
  for (const c of h.cycles.filter((x) => x.next && x.counted && x.start >= from)) {
    for (let d = c.start; d < c.next!; d = addDays(d, 1)) {
      const phase = phaseOf(c, d);
      const r = rows.get(d);
      if (!phase || !r) continue;
      for (const m of CYCLE_METRICS) {
        const v = valueOf[m](r);
        if (!finite(v)) continue;
        const a = acc[m][phase];
        a.sum += v;
        a.n += 1;
        a.cycles.add(c.start);
      }
    }
  }
  const norms = emptyNorms();
  for (const m of CYCLE_METRICS)
    for (const p of PHASES) {
      const a = acc[m][p];
      if (a.n >= NORM_MIN.values && a.cycles.size >= NORM_MIN.cycles) norms[m][p] = { mean: a.sum / a.n, n: a.n, cycles: a.cycles.size };
    }
  const todayRow = rows.get(today);
  const todayValues = emptyValues();
  if (todayRow) for (const m of CYCLE_METRICS) todayValues[m] = valueOf[m](todayRow) ?? null;

  return {
    ...base,
    current,
    prediction: current ? h.prediction : null,
    late: current && h.prediction && today > h.prediction.late ? daysBetween(h.prediction.late, today) : 0,
    stats: h.stats,
    completed: h.cycles.filter((c) => c.next && c.counted).length,
    luteal: h.luteal,
    cycles: h.cycles
      .slice(-12)
      .reverse()
      .map(({ start, length, periodDays, counted, ovulation, shift }) => ({ start, length, periodDays, counted, ovulation, shift })),
    norms,
    todayValues,
    periods: periods.length,
  };
}

export type CycleNote = { day: number | null; phase: Phase | null; estimated: boolean; rhrShift: number | null; next: Prediction | null; late: number };

/**
 * The Health card's and the line Recovery and the Monitor show: cycle day, phase and, outside the follicular phase, how
 * much higher or lower resting HR usually runs in this phase than in the follicular one (`day` null with no period in
 * the last 60 days). Null for a profile that isn't female or with no period logged.
 */
export async function getCycleNote(ctx: QueryCtx): Promise<CycleNote | null> {
  const vm = await getCycle(ctx);
  if (!vm.show || !vm.periods) return null;
  if (!vm.current) return { day: null, phase: null, estimated: false, rhrShift: null, next: null, late: 0 };
  const { phase } = vm.current;
  const here = phase ? vm.norms.rhr[phase] : undefined;
  const base = vm.norms.rhr.follicular;
  return {
    day: vm.current.day,
    phase,
    estimated: phase !== "menstrual" && (vm.current.ovulation?.from ?? "counted") === "counted",
    rhrShift: phase && phase !== "follicular" && here && base ? here.mean - base.mean : null,
    next: vm.prediction,
    late: vm.late,
  };
}

/**
 * The person's cycles as of `asOf`, read as getCycle reads them (the timeline's cycle day); empty unless the profile is
 * female and periods are logged.
 */
export async function cyclesOf(ctx: QueryCtx, asOf: string): Promise<Cycle[]> {
  if (ctx.profile.sex !== "female") return [];
  const { bleeds, lhPositive } = signsOf(await ctx.store.loggedEntriesOf(["menstrual-period", "ovulation-test"]));
  const periods = periodsOf(bleeds).filter((p) => p.start <= asOf);
  if (!periods.length) return [];
  const rows = await loadDays(ctx, periods[Math.max(0, periods.length - 1 - NORM_CYCLES)].start, asOf);
  const temps = new Map<string, number>();
  for (const [d, r] of rows) if (finite(r.metrics?.nightlyTempC)) temps.set(d, r.metrics.nightlyTempC);
  return cycleHistory(periods, { lhPositive, temps }, asOf).cycles;
}

/** The cycle and phase of a past day (the coach's and timeline's view); null without one. */
export function phaseOnDay(cycles: Cycle[], day: string): { start: string; day: number; phase: Phase | null } | null {
  const c = cycleOn(cycles, day);
  return c ? { start: c.start, day: daysBetween(c.start, day) + 1, phase: phaseOf(c, day) } : null;
}
