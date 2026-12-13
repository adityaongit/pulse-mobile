// Own algorithm (docs/algorithms/cycle.md): logged bleeding to periods and cycles, the person's own cycle statistics,
// the next period's window, each cycle's ovulation estimate (an LH test, a temperature shift, else counted back from the
// next period) and each day's phase. Pure: days are "YYYY-MM-DD" strings, `asOf` is given.

export const cycleConfig = {
  /** Bleeding days at most this many days apart are one period. */
  mergeGapDays: 1,
  /** Cycles shorter or longer than these are left out of the statistics: a missed or an extra log, not a cycle. */
  minCycleDays: 15,
  maxCycleDays: 60,
  /** Completed cycles the statistics read, newest first. */
  recentCycles: 12,
  /** Completed cycles needed for a prediction. */
  predictMin: 3,
  /**
   * Days from the estimated ovulation day to the next period's start when the person has no luteal length of their own.
   * Real-world cycles averaged a 12.4-day luteal phase (Bull 2019), shorter than the textbook 14.
   */
  lutealDays: 13,
  /** The person's own luteal length takes over with this many completed cycles that show an ovulation sign. */
  ownLutealMin: 3,
  /** Own luteal lengths outside Bull 2019's spread (7 to 17 days) are left out. */
  lutealRange: [7, 17] as const,
  /** The ovulation window either side of the estimate: counted back from the next period, or from a sign. */
  windowCounted: 2,
  windowSign: 1,
  /** Days after a positive LH test that ovulation is placed (WHO 1980: median 32 h from the LH rise). */
  lhToOvulation: 1,
  /** Temperature shift: three readings over the six before, the third at least this much over their highest (°C). */
  shiftLow: 6,
  shiftHigh: 3,
  shiftRiseC: 0.2,
};

export type Bleed = { start: string; end: string };
export type Period = { start: string; end: string; days: number };
export type OvulationSource = "lh" | "temperature" | "counted";
export type Ovulation = { day: string; low: string; high: string; from: OvulationSource };
export type Phase = "menstrual" | "follicular" | "ovulation" | "luteal";

export type Cycle = {
  start: string;
  /** The period that opens the cycle. */
  periodEnd: string;
  periodDays: number;
  /** The next period's start; null for the cycle still running. */
  next: string | null;
  /** Days from this start to the next; null while running. */
  length: number | null;
  /** Inside the statistics' bounds (15 to 60 days). */
  counted: boolean;
  ovulation: Ovulation | null;
  /** The first day of a temperature shift in this cycle, if any. */
  shift: string | null;
};

export type CycleStats = { n: number; median: number; p25: number; p75: number; periodMedian: number };
export type Prediction = { day: string; early: string; late: string };

const DAY_MS = 86_400_000;
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/** The q-quantile of sorted values, linearly interpolated between order statistics. */
function quantile(s: number[], q: number): number {
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  return lo + 1 < s.length ? s[lo] + (s[lo + 1] - s[lo]) * (i - lo) : s[lo];
}
const medianOf = (xs: number[]) => quantile([...xs].sort((a, b) => a - b), 0.5);

/** Bleeding entries merged into periods: overlapping or at most one day apart. Sorted by start. */
export function periodsOf(bleeds: Bleed[]): Period[] {
  const out: Period[] = [];
  for (const b of [...bleeds].filter((x) => x.start <= x.end).sort((x, y) => (x.start < y.start ? -1 : x.start > y.start ? 1 : 0))) {
    const last = out[out.length - 1];
    if (last && daysBetween(last.end, b.start) <= cycleConfig.mergeGapDays + 1) {
      if (b.end > last.end) last.end = b.end;
      last.days = daysBetween(last.start, last.end) + 1;
    } else out.push({ start: b.start, end: b.end, days: daysBetween(b.start, b.end) + 1 });
  }
  return out;
}

/**
 * The first day of a temperature shift between `from` and `to`: three readings in a row higher than each of the six
 * before them, the third at least 0.2 °C over the highest of the six. All nine days need a reading.
 */
export function temperatureShift(temps: ReadonlyMap<string, number>, from: string, to: string): string | null {
  const c = cycleConfig;
  for (let d = addDays(from, c.shiftLow); daysBetween(d, to) >= c.shiftHigh - 1; d = addDays(d, 1)) {
    const low: number[] = [];
    for (let i = c.shiftLow; i >= 1; i--) {
      const v = temps.get(addDays(d, -i));
      if (v == null) break;
      low.push(v);
    }
    if (low.length < c.shiftLow) continue;
    const high: number[] = [];
    for (let i = 0; i < c.shiftHigh; i++) {
      const v = temps.get(addDays(d, i));
      if (v == null) break;
      high.push(v);
    }
    if (high.length < c.shiftHigh) continue;
    const cover = Math.max(...low);
    if (high.every((v) => v > cover) && high[c.shiftHigh - 1] >= cover + c.shiftRiseC - 1e-9) return d;
  }
  return null;
}

export type CycleSigns = {
  /** Days with a positive LH test (POSITIVE or LUTEINIZING_HORMONE_SURGE). */
  lhPositive: string[];
  /** Nightly temperature by day (°C). */
  temps: ReadonlyMap<string, number>;
};

const around = (day: string, from: OvulationSource, half: number): Ovulation => ({ day, low: addDays(day, -half), high: addDays(day, half), from });

/**
 * The ovulation a sign shows in a cycle running `start` to `until`: the day after its first positive LH test, else the
 * day before a temperature shift (the temperature rises after ovulation). The shift's six low readings may start on the
 * cycle's first day; an LH test counts after the period.
 */
function signedOvulation(signs: CycleSigns, start: string, periodEnd: string, until: string): { ovulation: Ovulation | null; shift: string | null } {
  const c = cycleConfig;
  const shift = temperatureShift(signs.temps, start, until);
  const lh = signs.lhPositive.filter((d) => d > periodEnd && d <= until).sort()[0];
  if (lh) {
    const day = addDays(lh, c.lhToOvulation);
    return { ovulation: around(day > until ? until : day, "lh", c.windowSign), shift };
  }
  return { ovulation: shift ? around(addDays(shift, -1), "temperature", c.windowSign) : null, shift };
}

const counted = (next: string, luteal: number): Ovulation => around(addDays(next, -luteal), "counted", cycleConfig.windowCounted);

/** The person's own luteal length: the median days from a signed ovulation to the next period, with 3 such cycles. */
export function ownLuteal(cycles: Cycle[]): number | null {
  const [lo, hi] = cycleConfig.lutealRange;
  const xs = cycles.flatMap((c) => (c.next && c.ovulation && c.ovulation.from !== "counted" ? [daysBetween(c.ovulation.day, c.next)] : [])).filter((x) => x >= lo && x <= hi);
  return xs.length >= cycleConfig.ownLutealMin ? Math.round(medianOf(xs)) : null;
}

/** Statistics over the newest 12 counted, completed cycles; null with none. */
export function cycleStats(cycles: Cycle[]): CycleStats | null {
  const done = cycles.filter((c) => c.counted && c.length != null).slice(-cycleConfig.recentCycles);
  if (!done.length) return null;
  const lengths = done.map((c) => c.length!).sort((a, b) => a - b);
  return { n: done.length, median: quantile(lengths, 0.5), p25: quantile(lengths, 0.25), p75: quantile(lengths, 0.75), periodMedian: medianOf(done.map((c) => c.periodDays)) };
}

/** The next start from the latest start: the median cycle on, between the quartiles; null under 3 completed cycles. */
export function predictNext(latestStart: string, stats: CycleStats | null): Prediction | null {
  if (!stats || stats.n < cycleConfig.predictMin) return null;
  return { day: addDays(latestStart, Math.round(stats.median)), early: addDays(latestStart, Math.round(stats.p25)), late: addDays(latestStart, Math.round(stats.p75)) };
}

export type CycleHistory = { cycles: Cycle[]; stats: CycleStats | null; prediction: Prediction | null; luteal: { days: number; own: boolean } };

/**
 * Periods (from `periodsOf`) to cycles up to `asOf`: each with its length, its ovulation (a sign in the cycle, else
 * counted back from the next start, for the running cycle from the predicted one) and a temperature shift if any.
 */
export function cycleHistory(periods: Period[], signs: CycleSigns, asOf: string): CycleHistory {
  const ps = periods.filter((p) => p.start <= asOf);
  const cycles: Cycle[] = ps.map((p, i) => {
    const next = ps[i + 1]?.start ?? null;
    const length = next ? daysBetween(p.start, next) : null;
    const until = next ? addDays(next, -1) : asOf;
    const { ovulation, shift } = signedOvulation(signs, p.start, p.end, until);
    return {
      start: p.start,
      periodEnd: p.end,
      periodDays: p.days,
      next,
      length,
      counted: length != null && length >= cycleConfig.minCycleDays && length <= cycleConfig.maxCycleDays,
      ovulation,
      shift,
    };
  });
  const own = ownLuteal(cycles);
  const luteal = own ?? cycleConfig.lutealDays;
  for (const c of cycles) if (!c.ovulation && c.next && c.counted) c.ovulation = counted(c.next, luteal);
  const stats = cycleStats(cycles);
  const last = cycles[cycles.length - 1];
  const prediction = last ? predictNext(last.start, stats) : null;
  if (last && !last.next && !last.ovulation && prediction) {
    const o = counted(prediction.day, luteal);
    if (o.day > last.periodEnd) last.ovulation = o;
  }
  return { cycles, stats, prediction, luteal: { days: luteal, own: own != null } };
}

/** The cycle a day falls in (its start on or before the day, before the next start); null before the first. */
export function cycleOn(cycles: Cycle[], day: string): Cycle | null {
  for (let i = cycles.length - 1; i >= 0; i--) if (cycles[i].start <= day) return !cycles[i].next || day < cycles[i].next! ? cycles[i] : null;
  return null;
}

/**
 * A day's phase within its cycle: the period's days, the ovulation window, the days between (follicular) and after
 * (luteal). Null when the cycle has no ovulation estimate and the day is past the period, or past 60 days.
 */
export function phaseOf(c: Cycle, day: string): Phase | null {
  if (day < c.start || daysBetween(c.start, day) >= cycleConfig.maxCycleDays) return null;
  if (day <= c.periodEnd) return "menstrual";
  if (!c.ovulation) return null;
  if (day < c.ovulation.low) return "follicular";
  if (day <= c.ovulation.high) return "ovulation";
  return "luteal";
}
