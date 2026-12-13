// Home blood pressure (docs/algorithms/home-bp.md): the protocol guidelines give for readings taken at home (morning
// and evening, over up to 7 days, the first day left out, at least 3 days kept) and the thresholds for a home average,
// which sit below the office ones. Pure: the caller gives each reading's local day and minute of the day.

export type HomeReading = { day: string; minute: number; sys: number; dia: number };
export type BpSession = "morning" | "evening" | "other";

/** Morning is 04:00 to 11:59, evening 16:00 to 23:59 (Pulse's windows for "on waking" and "before the evening meal or bed"). */
export const MORNING_MIN = [4 * 60, 12 * 60] as const;
export const EVENING_MIN = [16 * 60, 24 * 60] as const;
export const sessionOf = (minute: number): BpSession =>
  minute >= MORNING_MIN[0] && minute < MORNING_MIN[1] ? "morning" : minute >= EVENING_MIN[0] && minute < EVENING_MIN[1] ? "evening" : "other";

export const homeBpConfig = {
  /** The protocol's days, ending on the latest day with a morning or evening reading. */
  windowDays: 7,
  /** Days kept after the first is left out. */
  minDays: 3,
};

/** ESH and the ACC/AHA table of corresponding values put the home equivalent of an office 140/90 at 135/85. */
export const HOME_THRESHOLD = { sys: 135, dia: 85 } as const;

export type BpMean = { sys: number; dia: number; n: number };
export type HomeWeek =
  | { status: "ok"; from: string; to: string; days: number; readings: number; leftOut: string; mean: BpMean; morning: BpMean | null; evening: BpMean | null }
  | { status: "not_enough"; from: string | null; to: string | null; days: number; readings: number };

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

export function meanOf(rs: { sys: number; dia: number }[]): BpMean | null {
  if (!rs.length) return null;
  return { sys: rs.reduce((a, r) => a + r.sys, 0) / rs.length, dia: rs.reduce((a, r) => a + r.dia, 0) / rs.length, n: rs.length };
}

/**
 * The latest home week: the 7 days ending on the latest day with a morning or evening reading on or before `asOf`, its
 * first measured day left out, every morning and evening reading of the rest averaged. Needs 3 measured days after the
 * first; midday readings don't count.
 */
export function homeWeek(readings: HomeReading[], asOf: string): HomeWeek {
  const timed = readings.filter((r) => r.day <= asOf && sessionOf(r.minute) !== "other");
  if (!timed.length) return { status: "not_enough", from: null, to: null, days: 0, readings: 0 };
  const to = timed.reduce((d, r) => (r.day > d ? r.day : d), timed[0].day);
  const from = addDays(to, -(homeBpConfig.windowDays - 1));
  const inWeek = timed.filter((r) => r.day >= from);
  const days = [...new Set(inWeek.map((r) => r.day))].sort();
  if (days.length - 1 < homeBpConfig.minDays) return { status: "not_enough", from, to, days: days.length, readings: inWeek.length };
  const leftOut = days[0];
  const kept = inWeek.filter((r) => r.day !== leftOut);
  return {
    status: "ok",
    from,
    to,
    days: days.length - 1,
    readings: kept.length,
    leftOut,
    mean: meanOf(kept)!,
    morning: meanOf(kept.filter((r) => sessionOf(r.minute) === "morning")),
    evening: meanOf(kept.filter((r) => sessionOf(r.minute) === "evening")),
  };
}

export type HomeCategory = "normal" | "elevated" | "stage1" | "stage2" | "below" | "high";

/**
 * A home average against the guideline the person picked. ESH: at or above 135/85 is high at home. ACC/AHA (its table
 * of corresponding values): 120/80, 130/80 and 135/85 at home match the office 120/80, 130/80 and 140/90.
 */
export function homeCategory(sys: number, dia: number, guideline: "aha" | "esh"): HomeCategory {
  const high = sys >= HOME_THRESHOLD.sys || dia >= HOME_THRESHOLD.dia;
  if (guideline === "esh") return high ? "high" : "below";
  if (high) return "stage2";
  if (sys >= 130 || dia >= 80) return "stage1";
  if (sys >= 120) return "elevated";
  return "normal";
}

/** Weekly means of morning and evening readings, oldest first: `weeks` blocks of 7 days ending on `asOf`; null for an empty block. */
export function weeklyMeans(readings: HomeReading[], asOf: string, weeks: number): ({ from: string; to: string } & (BpMean | { sys: null; dia: null; n: 0 }))[] {
  const out = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const to = addDays(asOf, -7 * w);
    const from = addDays(to, -6);
    const m = meanOf(readings.filter((r) => r.day >= from && r.day <= to && sessionOf(r.minute) !== "other"));
    out.push({ from, to, ...(m ?? { sys: null, dia: null, n: 0 as const }) });
  }
  return out;
}
