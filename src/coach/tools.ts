// The coach's tools, ported from Pulse's src/server/coach/tools.ts: read-only, bound to this person's QueryCtx by
// closure (the model never names a person or a store), each a compact digest of an existing screen query. A metric
// without a value carries its reason code instead, so the model can say "calibrating" rather than guess. No chart
// series, ids or raw payloads.
import { tool, type InferToolOutput } from "ai";
import { z } from "zod";
import { i18n } from "@/i18n/config";
import { trainingGuidance } from "@/core/algorithms/coaching";
import type { Metric } from "@/lib/reasons";
import { addDays, daysBetween } from "@/lib/time";
import { getActivities } from "@/queries/activities";
import { costDigest } from "@/queries/activityCost";
import { getActivity } from "@/queries/activity";
import { dayStartOf, firstDay, loadDays, maybe, meanSd, todayOf, type QueryCtx } from "@/queries/common";
import { acwrStatus, getFitness, getHealthHub, getMonitor, getStress } from "@/queries/health";
import { energyBankVM, latestReport } from "@/queries/home";
import { getJournalInsights } from "@/queries/journal";
import { MARKERS } from "@/lib/labs";
import { getLabPanel, getLabs, getMarker } from "@/queries/labs";
import { getMetabolic } from "@/queries/metabolic";
import { CYCLE_METRICS, getCycle } from "@/queries/cycle";
import { getStrength } from "@/queries/strength";
import { contextsOf, ecgTrace, getIrnNotices } from "@/queries/heartRhythmExtras";
import { getGlucose } from "@/queries/glucose";
import { getHomeBp } from "@/queries/homeBp";
import type { DriverRow } from "@/queries/drivers";
import { getRecovery } from "@/queries/recovery";
import { getReport } from "@/queries/reports";
import { getSleep } from "@/queries/sleep";
import { getStrain } from "@/queries/strain";
import { TREND_METRICS, trendMetric, type TrendMetricKey } from "@/queries/trends";
import type { SignalInput, WatchSignalVM } from "@/queries/watchSignals";
import { defaultTexts, type Texts } from "./texts";

const round = (v: number, dp = 0) => Math.round(v * 10 ** dp) / 10 ** dp;

/** A number metric as `{ value }` or `{ value: null, reason }`; provisional only when it is. */
export function num(m: Metric<number>, dp = 0) {
  return { value: m.value === null ? null : round(m.value, dp), reason: m.value === null ? (m.reason ?? "no_data") : null, provisional: m.provisional, ...(m.nightsLeft !== undefined && { nightsLeft: m.nightsLeft }) };
}

const Day = (description: string) => z.iso.date().optional().describe(description);

async function dayOf(ctx: QueryCtx, day: string | undefined) {
  const today = todayOf(ctx);
  if (!day || day > today) return today;
  const first = await firstDay(ctx);
  return first && day < first ? first : day;
}

export async function sleepDigest(ctx: QueryCtx, day: string) {
  const s = await getSleep(day, ctx);
  return {
    day,
    timeZone: ctx.timeZone,
    performance: { ...num(s.performance), unit: "%" },
    asleepMinutes: num(s.hours.value ? { ...s.hours, value: s.hours.value.asleepMin } : { ...s.hours, value: null }),
    need: s.hoursVsNeed,
    summary: s.summary.map((v) => ({ key: v.key, label: v.label, unit: v.unit ?? null, ...num(v.metric, 1), baseline: v.average, status: v.status ?? null })),
    details: s.details.map((v) => ({ key: v.key, label: v.label, unit: v.unit ?? null, ...num(v.metric, 1), baseline: v.average })),
    stages: s.stages?.value
      ? { value: { bedAt: s.stages.value.bed, wakeAt: s.stages.value.wake, rows: s.stages.value.rows.map((r) => ({ stage: r.label, minutes: round(r.minutes), pct: round(r.pct) })) }, reason: null, provisional: s.stages.provisional }
      : { value: null, reason: s.stages?.reason ?? "no_data", provisional: false },
    planner: s.planner,
    insight: s.insight,
  };
}

export async function trendDigest(ctx: QueryCtx, metric: TrendMetricKey, start?: string, end?: string) {
  const to = end && end < todayOf(ctx) ? end : todayOf(ctx);
  const requested = start ?? addDays(to, -13);
  const from = requested > to ? to : requested < addDays(to, -89) ? addDays(to, -89) : requested;
  const count = daysBetween(from, to) + 1;
  const priorEnd = addDays(from, -1);
  const priorStart = addDays(from, -count);
  const rows = await loadDays(ctx, priorStart, to);
  // In the person's units, as the screens show it.
  const m = trendMetric(metric);
  const points = (a: string, b: string) => {
    const out = [];
    for (let day = a; day <= b; day = addDays(day, 1)) {
      const row = rows.get(day)!;
      const partial = !!m.partialToday && day === todayOf(ctx);
      const v = partial ? null : m.pick(row);
      const rec = row.recovery;
      const reason = metric === "recovery" && rec?.reason ? rec.reason : "no_data";
      out.push({ day, ...num(maybe(v, reason, !!m.provisional?.(row)), 1), ...(partial && { excludedPartialDay: true }) });
    }
    return out;
  };
  const current = points(from, to);
  const previous = points(priorStart, priorEnd);
  const stats = (p: typeof current) => ({ average: num(maybe(meanSd(p.map((d) => d.value)).mean, "no_data", p.some((d) => d.provisional)), 1), observedDays: p.filter((d) => d.value !== null).length });
  return { metric: m.label, key: metric, unit: m.unit ?? (m.format === "duration" ? "min" : null), start: from, end: to, requestedStart: start ?? null, requestedEnd: end ?? null, calendarDays: count, ...stats(current), previous: { start: priorStart, end: priorEnd, ...stats(previous) }, points: current };
}

export async function dayDigest(ctx: QueryCtx, day: string) {
  const [rec, sleep, strain, stress, rows] = await Promise.all([getRecovery(day, ctx), getSleep(day, ctx), getStrain(day, ctx), getStress(day, ctx), loadDays(ctx, day, day)]);
  const row = rows.get(day);
  const bank = energyBankVM(ctx, row, day, rec.isToday, null);
  // The day's food as the Nutrition screen counts it: the day loader has already added Pulse's own entries to the
  // source's roll-up, a meal logged in both apps once (src/queries/food.ts). Today is still being eaten, so it is
  // provisional.
  const eaten = (v: number | undefined) => num(maybe(v, "no_data", rec.isToday), 1);
  return {
    day,
    isToday: rec.isToday,
    guidance: trainingGuidance({
      recovery: rec.recovery.value,
      provisional: rec.recovery.provisional,
      sleepPerformance: sleep.performance.value,
      strain: strain.strain.value,
      targetHigh: strain.target.value?.high ?? null,
      loadStatus: rows.get(day)?.trainingLoad?.acwr == null ? null : acwrStatus(rows.get(day)!.trainingLoad!.acwr!).status,
    }),
    recovery: {
      ...num(rec.recovery),
      unit: "%",
      band: rec.band,
      contributors: rec.contributors.map((c) => ({
        label: c.label,
        unit: c.unit,
        ...num(c.metric, 1),
        baseline: c.baseline && round(c.baseline.mean, 1),
        points: c.points === null ? null : round(c.points, 1),
      })),
    },
    sleep: {
      performance: { ...num(sleep.performance), unit: "%" },
      hoursAsleep: sleep.hours.value ? round(sleep.hours.value.asleepMin / 60, 1) : null,
      hoursNeeded: sleep.hoursVsNeed.value ? round(sleep.hoursVsNeed.value.needMin / 60, 1) : null,
      stages: sleep.stages?.value?.rows.map((r) => ({ stage: r.label, minutes: Math.round(r.minutes), pct: Math.round(r.pct) })) ?? null,
    },
    strain: {
      ...num(strain.strain),
      scale: i18n.t("coachTools:strainScale"),
      soFar: strain.soFar,
      target: strain.target.value ? [round(strain.target.value.low), round(strain.target.value.high)] : null,
      coachLine: strain.coach,
    },
    energyBank: { value: bank.value ? { current: round(bank.value.current), charged: round(bank.value.charged), drained: round(bank.value.drained), asOf: bank.value.until } : null, reason: bank.reason, provisional: bank.provisional },
    stress: stress.gauge.value ? { ...num({ ...stress.gauge, value: stress.gauge.value.value }), level: stress.gauge.value.level } : num({ ...stress.gauge, value: null }),
    nutrition: {
      kcal: { ...eaten(row?.extra.calories_in), unit: "kcal" },
      protein: { ...eaten(row?.extra.protein), unit: "g" },
      carbs: { ...eaten(row?.extra.carbs), unit: "g" },
      fat: { ...eaten(row?.extra.fat), unit: "g" },
    },
  };
}

const SIGNAL_INPUT: Record<SignalInput["key"], string> = { rhr: "restingHrBpm", hrv: "hrvMs", steps: "stepsPerDay", bedH: "hoursInBed", bedSdH: "nightToNightSpreadOfHoursInBed", weight: "weightKg" };

/** A watch signal for the coach: the month against the person's own three before it, what moved it, and the study's third. */
export function signalDigest(s: WatchSignalVM) {
  const input = (i: SignalInput) => {
    const [month, monthsBefore] = [round(i.now, 1), round(i.before, 1)];
    return { input: SIGNAL_INPUT[i.key], month, monthsBefore, pushedTheSignal: month === monthsBefore ? "no" : i.up ? "up" : "down" };
  };
  return {
    month: s.month,
    monthNotOver: s.soFar,
    comparedWithMonths: { from: s.from, to: s.to },
    level: s.level,
    ...(s.level === null && { reason: "not_enough_data", fullDaysInMonth: s.days, fullDaysInMonthsBefore: s.daysBefore, fewestDaysToGo: s.next.toGo }),
    inputs: s.inputs.map(input),
    amongStudyPeople: s.study && { third: (["lower", "middle", "upper"] as const)[s.study.third], per100WithTheCondition: s.study.per100 },
  };
}

/** Panels the blood-work overview returns in full; older ones are only counted. */
const LAB_PANELS = 3;

/**
 * Blood work for the coach: the newest panels' results as printed with their flags, the insulin-resistance indices,
 * Phenotypic Age, the watch's insulin resistance signal and the Google Health monthly trends; with `marker`, that marker's
 * history instead. The values were typed or read from a report and checked by the person; nothing here is a diagnosis.
 */
export async function labsDigest(ctx: QueryCtx, marker?: string) {
  if (marker) {
    const m = await getMarker(ctx, marker);
    if (!m) return { marker, history: null, reason: "no_data" };
    return { marker: m.label, unit: m.unit, guideline: m.ref ? { low: m.ref.low ?? null, high: m.ref.high ?? null, source: m.ref.src } : null, history: m.points.map((p) => ({ day: p.day, value: round(p.value, 2), flag: p.flag })) };
  }
  const [labs, met] = await Promise.all([getLabs(ctx), getMetabolic(ctx)]);
  const panels = (await Promise.all(labs.panels.slice(0, LAB_PANELS).map((p) => getLabPanel(ctx, p.id)))).filter((p) => p !== null);
  return {
    panels: panels.map((p) => ({
      day: p.day,
      lab: p.lab,
      fasting: p.fasting,
      results: p.groups.flatMap((g) =>
        g.markers.map((r) => ({
          marker: r.label,
          value: r.value,
          ...(r.cmp ? { printedAs: `${r.cmp}${r.value}` } : {}),
          unit: r.unit,
          flag: r.flag,
          range: r.range ? { low: r.range.low, high: r.range.high, unit: r.range.unit, from: r.range.src === "report" ? "report" : `guideline ${r.range.src}` } : null,
        })),
      ),
    })),
    olderPanels: Math.max(0, labs.panels.length - LAB_PANELS),
    insulinResistance: met.indices
      ? {
          panelDay: met.indices.day,
          indices: met.indices.results.map((r) => ({ index: r.key, value: r.value === null ? null : round(r.value, 2), studyCutoff: r.cutoff, aboveCutoff: r.above, missingMarkers: r.missing, needs: r.need })),
        }
      : null,
    phenotypicAge: met.pheno.value
      ? { years: round(met.pheno.value.value, 1), age: round(met.pheno.value.age, 1), difference: round(met.pheno.value.delta, 1), day: met.pheno.value.day, panels: met.pheno.value.panels }
      : { years: null, reason: met.pheno.reason ?? "no_data", missingMarkers: met.pheno.missing ?? [] },
    pulseAge: met.pulseAge === null ? null : round(met.pulseAge, 1),
    watchInsulinResistanceSignal: signalDigest(met.signal),
    googleHealthTrends: {
      insulinResistance: met.trends.ir.map((t) => ({ month: t.month, level: t.level, text: t.text })),
      bloodPressure: met.trends.bp.map((t) => ({ month: t.month, level: t.level, text: t.text })),
    },
    higherVsTypicalMonths: { insulinResistance: met.compare.ir, bloodPressure: met.compare.bp },
  };
}

const roundOrNull = (v: number | null, digits: number) => (v == null ? null : round(v, digits));

/** A factor's effect for the coach: the clear ones and those without a clear difference; short ones are only counted. */
function driversDigest(drivers: DriverRow[]) {
  const shown = drivers.filter((d) => d.label !== "not_enough_data");
  return {
    factors: shown.map((d) => ({ factor: d.name, effect: d.label, daysWith: d.nYes, daysWithout: d.nNo, meanWith: roundOrNull(d.meanYes, 1), meanWithout: roundOrNull(d.meanNo, 1), difference: roundOrNull(d.delta, 1), ci90: d.ciLow == null || d.ciHigh == null ? null : [round(d.ciLow, 1), round(d.ciHigh, 1)] })),
    factorsShortOfDays: drivers.length - shown.length,
  };
}

/**
 * Blood pressure for the coach: the watch's monthly signal, then from a cuff the latest home week by the guideline
 * protocol (first day left out), morning and evening over 30 days, weekly averages and what moves the morning reading,
 * and the Google Health monthly trend as typed. A wearable's estimates are counted, never averaged.
 */
export async function bloodPressureDigest(ctx: QueryCtx) {
  const vm = await getHomeBp(ctx);
  const w = vm.week;
  const pair = (m: { sys: number; dia: number; n: number } | null) => (m ? { systolic: round(m.sys, 0), diastolic: round(m.dia, 0), readings: m.n } : null);
  return {
    guideline: vm.guideline,
    homeWeek:
      w.status === "ok"
        ? { from: w.from, to: w.to, days: w.days, readings: w.readings, firstDayLeftOut: w.leftOut, average: pair(w.mean), morning: pair(w.morning), evening: pair(w.evening), category: vm.category }
        : { average: null, reason: "not_enough_data", measuredDaysInLatestWeek: w.days, needsDays: 4 },
    last30Days: { morning: pair(vm.morning30), evening: pair(vm.evening30) },
    weeklyAverages: vm.weekly.filter((x) => x.n > 0).map((x) => ({ from: x.from, to: x.to, systolic: roundOrNull(x.sys, 0), diastolic: roundOrNull(x.dia, 0), readings: x.n })),
    morningSystolicDrivers: driversDigest(vm.drivers),
    watchSignal: signalDigest(vm.signal),
    googleHealthTrend: vm.trends.map((t) => ({ month: t.month, level: t.level, text: t.text })),
    cuffReadings90Days: vm.readings90,
    wearableEstimatesLeftOut90Days: vm.derived90,
  };
}

/**
 * Glucose for the coach: with a sensor, the last 14 days (mean, GMI, CV, time in ranges, overnight mean), each logged
 * meal's response and what moves the daily mean; with a meter, the readings by their relation to a meal.
 */
export async function glucoseDigest(ctx: QueryCtx) {
  const vm = await getGlucose(ctx);
  const share = (v: number) => round(v * 100, 1);
  const s = vm.cgm?.summary;
  return {
    source: vm.kind === "cgm" ? "continuous_monitor" : vm.kind === "spot" ? "meter" : null,
    ...(vm.kind === "none" ? { reason: "no_data" } : {}),
    last14Days: s
      ? {
          days: s.days,
          coveragePct: share(s.coverage),
          meanMgdl: round(s.mean, 0),
          gmiPct: s.gmi == null ? null : round(s.gmi, 1),
          cvPct: round(s.cv, 1),
          timeInRangesPct: { veryLowUnder54: share(s.ranges.veryLow), low54to69: share(s.ranges.low), inRange70to180: share(s.ranges.inRange), tight70to140: share(s.ranges.tight), high181to250: share(s.ranges.high), veryHighOver250: share(s.ranges.veryHigh) },
          overnightMeanMgdl: s.overnightMean == null ? null : round(s.overnightMean, 0),
          meetsDataSufficiency: s.sufficient,
        }
      : null,
    meals: vm.meals.map((m) => ({ day: m.day, time: m.time, foods: m.foods, carbsG: m.carbs, baselineMgdl: round(m.response.baseline, 0), peakMgdl: round(m.response.peak, 0), riseMgdl: round(m.response.rise, 0), minutesToPeak: m.response.minutesToPeak, iauc2h: round(m.response.iauc, 0), anotherMealWithin2h: m.response.overlapped })),
    meter: vm.spot
      ? {
          fasting: vm.spot.fasting && { meanMgdl: round(vm.spot.fasting.mean, 0), readings: vm.spot.fasting.n },
          beforeMeal: vm.spot.beforeMeal && { meanMgdl: round(vm.spot.beforeMeal.mean, 0), readings: vm.spot.beforeMeal.n },
          afterMeal: vm.spot.afterMeal && { meanMgdl: round(vm.spot.afterMeal.mean, 0), readings: vm.spot.afterMeal.n },
          latest: vm.spot.recent.slice(0, 10).map((r) => ({ day: r.day, time: r.time, mgdl: round(r.mgdl, 0), relation: r.relation })),
        }
      : null,
    dailyMeanDrivers: driversDigest(vm.drivers),
  };
}

/**
 * The menstrual cycle for the coach: today's cycle day and phase with how it was placed, the next period's window, the
 * person's cycle statistics, each phase's usual wearable values from earlier cycles beside last night, and the recent
 * cycles. Female profiles only.
 */
export async function cycleDigest(ctx: QueryCtx) {
  const vm = await getCycle(ctx);
  if (!vm.show) return { cycle: null, reason: "not_female_profile" };
  if (!vm.periods) return { cycle: null, reason: "no_data" };
  const c = vm.current;
  return {
    today: c ? { cycleDay: c.day, started: c.start, phase: c.phase, ovulation: c.ovulation && { day: c.ovulation.day, window: [c.ovulation.low, c.ovulation.high], from: c.ovulation.from } } : { cycleDay: null, reason: "no_period_in_60_days" },
    nextPeriod: vm.prediction ? { expected: vm.prediction.day, usualWindow: [vm.prediction.early, vm.prediction.late], daysLate: vm.late } : { expected: null, reason: "needs_3_complete_cycles", completeCycles: vm.completed },
    stats: vm.stats && { cycles: vm.stats.n, medianLength: round(vm.stats.median, 1), lengthQuartiles: [round(vm.stats.p25, 1), round(vm.stats.p75, 1)], medianPeriodDays: round(vm.stats.periodMedian, 1) },
    lutealDaysUsed: vm.luteal.days,
    lutealFromOwnSigns: vm.luteal.own,
    phaseAverages: Object.fromEntries(CYCLE_METRICS.map((m) => [m, Object.fromEntries(Object.entries(vm.norms[m]).map(([p, n]) => [p, { mean: round(n.mean, 2), readings: n.n, cycles: n.cycles }]))])),
    lastNight: Object.fromEntries(CYCLE_METRICS.map((m) => [m, vm.todayValues[m] == null ? null : round(vm.todayValues[m]!, 2)])),
    units: { rhr: "bpm", hrv: "ms", temp: "°C from the skin-temperature baseline", resp: "breaths/min", recovery: "%", sleep: "%" },
    recentCycles: vm.cycles.map((x) => ({ start: x.start, lengthDays: x.length, periodDays: x.periodDays, inAverages: x.counted, ovulation: x.ovulation && { day: x.ovulation.day, from: x.ovulation.from }, temperatureShift: x.shift })),
  };
}

/** ECG readings and irregular-rhythm notifications (Google Health API), each with its day's numbers; never the trace. */
export async function heartRhythmDigest(ctx: QueryCtx) {
  const records = await ctx.store.healthRecords(ctx.today);
  if (!records.length) return { heartRhythm: null, reason: "not_connected_or_no_records" };
  const ecg = records.filter((r) => r.kind === "ecg").slice(0, 20);
  const contexts = await contextsOf(ctx, [...new Set(ecg.map((r) => r.day))]);
  const readings = ecg.map((r) => {
    const d = r.data as { result?: string; avgBpm?: number | null };
    return { day: r.day, result: d.result ?? "RESULT_CLASSIFICATION_UNSPECIFIED", avgBpm: d.avgBpm ?? null, traceKept: ecgTrace(r) !== null, thatDay: contexts.get(r.day) ?? null };
  });
  const notices = (await getIrnNotices(ctx)).slice(0, 20).map((n) => ({ day: n.day, alertWindows: n.windows.map((w) => ({ minutes: Math.round((w.end - w.start) / 60), minBpm: w.minBpm, maxBpm: w.maxBpm })), thatDay: n.context }));
  return { ecgReadings: readings, irregularRhythmNotifications: notices, units: { avgBpm: "bpm", thatDay: "resting HR bpm, Recovery %, HRV ms with how it read against the baseline, Stress 0-100, sleep minutes the night before, journal answers of yes the day before" } };
}

/** Strength Trainer: freshness per muscle, the last 28 days, recent sessions, exercises' best estimated 1RM, records. */
export async function strengthDigest(ctx: QueryCtx) {
  const vm = await getStrength(ctx);
  if (!vm.any) return { strength: null, reason: "no_sets_logged" };
  return {
    last28Days: { sessions: vm.last28.sessions, loadKg: Math.round(vm.last28.load) },
    muscleFreshness: Object.fromEntries(vm.muscles.filter((m) => m.freshness != null).map((m) => [m.muscle, round(m.freshness!, 2)])),
    recentSessions: vm.sessions.map((s) => ({ day: s.day, sets: s.sets, loadKg: Math.round(s.load) })),
    exercises: vm.exercises.slice(0, 20).map((x) => ({ name: x.name, sessions: x.sessions, lastDay: x.lastDay, bestE1rmKg: x.best ? round(x.best.e1rm, 1) : null, bestDay: x.best?.day ?? null })),
    records: vm.records.map((r) => ({ name: r.name, day: r.day, e1rmKg: round(r.e1rm, 1), previousKg: round(r.previous, 1) })),
    units: { loadKg: "kg moved × reps, scaled by RPE (8 = 1)", e1rmKg: "Epley estimate", muscleFreshness: "1 = fresh, 0 = a whole usual session's load still fading" },
  };
}

/**
 * The tool set for this person. `t` gives each description (texts.ts). Parameter types and what each tool reads are
 * fixed here.
 */
export function coachTools(ctx: QueryCtx, t: Texts = defaultTexts) {
  return {
    get_day: tool({
      description: t("tool.get_day"),
      inputSchema: z.object({ day: Day(t("tool.get_day.day")) }),
      execute: async ({ day }) => dayDigest(ctx, await dayOf(ctx, day)),
    }),
    get_sleep: tool({
      description: t("tool.get_sleep"),
      inputSchema: z.object({ day: Day(t("tool.get_sleep.day")) }),
      execute: async ({ day }) => sleepDigest(ctx, await dayOf(ctx, day)),
    }),
    get_trend: tool({
      description: t("tool.get_trend"),
      inputSchema: z.object({ metric: z.enum(TREND_METRICS.map((m) => m.key) as [TrendMetricKey, ...TrendMetricKey[]]).describe(t("tool.get_trend.metric")), start: Day(t("tool.get_trend.start")), end: Day(t("tool.get_trend.end")) }),
      execute: async ({ metric, start, end }) => trendDigest(ctx, metric, start, end),
    }),
    get_activities: tool({
      description: t("tool.get_activities"),
      inputSchema: z.object({ days: z.number().int().min(1).max(90).default(14).describe(t("tool.get_activities.days")) }),
      execute: async ({ days }) => {
        const a = await getActivities(days, ctx);
        const all = a.groups.flatMap((g) =>
          g.items.filter((i) => i.kind === "activity").map((i) => ({
            id: i.id,
            day: g.day,
            name: i.name,
            minutes: Math.round((i.end - i.start) / 60_000),
            strain: num(i.strain, 1),
            distanceKm: i.distanceKm === null ? null : round(i.distanceKm, 1),
          })),
        );
        // Mobile: stretches of raised HR with no workout recorded (estimates, never scored), and each kind's recovery cost.
        const detected = a.groups.flatMap((g) =>
          g.detected.map((d) => ({ day: g.day, likely: d.label, minutes: Math.round((d.end - d.start) / 60_000), avgHr: d.avgHr, strain: d.strain === null ? null : round(d.strain, 1) })),
        );
        return {
          start: addDays(a.today, -(days - 1)),
          end: a.today,
          total: all.length,
          truncated: all.length > 30,
          workouts: all.slice(0, 30),
          detected: detected.slice(0, 30),
          recoveryCost: a.cost && costDigest(a.cost),
        };
      },
    }),
    get_activity: tool({
      description: t("tool.get_activity"),
      inputSchema: z.object({ id: z.string().min(1).max(100).describe(t("tool.get_activity.id")) }),
      execute: async ({ id }) => {
        const a = await getActivity(id, ctx);
        if (!a || a.day > todayOf(ctx)) return { workout: null, reason: "no_data" as const };
        return {
          workout: {
            id: a.id,
            day: a.day,
            name: a.name,
            minutes: Math.round((a.end - a.start) / 60_000),
            strain: num(a.strain, 1),
            stats: a.stats.map((v) => ({ label: v.label, unit: v.unit ?? null, ...num(v.metric, 1), baseline: v.average })),
            zones: a.zones,
            zoneNote: a.zoneNote,
            hrRecovery: a.hrr,
            insight: a.insight,
          },
          reason: null,
        };
      },
    }),
    get_journal_impacts: tool({
      description: t("tool.get_journal_impacts"),
      inputSchema: z.object({ outcome: z.enum(["recovery", "hrv", "sleep"]).default("recovery").describe(t("tool.get_journal_impacts.outcome")) }),
      execute: async ({ outcome }) => {
        const j = await getJournalInsights(outcome, ctx);
        return {
          outcome,
          unit: j.unit,
          effects: j.items.map((i) => ({ key: i.key, behaviour: i.label, effect: i.effect, confidenceInterval: i.ci ?? null, delta: round(i.delta, 1), withAvg: i.avgWith, withoutAvg: i.avgWithout, yesDays: i.yes, noDays: i.no })),
          needsMoreData: j.needsMore.map((n) => ({ behaviour: n.label, yesDays: n.yes, noDays: n.no })),
        };
      },
    }),
    get_health: tool({
      description: t("tool.get_health"),
      inputSchema: z.object({ day: Day(t("tool.get_health.day")) }),
      execute: async ({ day }) => {
        const d = await dayOf(ctx, day);
        // The web's todayOf reads ctx.now; the phone's reads ctx.today, so the dated context moves both.
        const dated = { ...ctx, today: d, now: Math.min(ctx.now, dayStartOf(ctx, addDays(d, 1)) - 1) };
        const [mon, hub, fit] = await Promise.all([getMonitor(d, dated), getHealthHub(dated), getFitness(dated)]);
        return {
          day: d,
          asOf: hub.day,
          trainingLoad: fit.trainingLoad,
          vitals: mon.vitals.map((v) => ({ vital: v.label, unit: v.unit, ...num(v.metric, 1), status: v.status, range: v.range })),
          illness: mon.illness,
          pulseAge: { value: hub.healthspan.value ? { years: round(hub.healthspan.value.pulseAge, 1), vsActualAge: round(hub.healthspan.value.deltaYears, 1) } : null, reason: hub.healthspan.reason, provisional: hub.healthspan.provisional },
          vo2max: { value: hub.fitness.value ? { vo2max: round(hub.fitness.value.vo2max, 1), category: hub.fitness.value.category } : null, reason: hub.fitness.reason, provisional: hub.fitness.provisional },
          trainingLoadRatio: hub.fitness.value?.acwr ?? null,
        };
      },
    }),
    get_report: tool({
      description: t("tool.get_report"),
      inputSchema: z.object({ kind: z.enum(["week", "month"]).default("week").describe(t("tool.get_report.kind")) }),
      execute: async ({ kind }) => {
        // The web reads More's latestWeek / latestMonth, which are this same latestReport.
        const latest = await latestReport(ctx, kind);
        const r = latest && (await getReport(latest.period, ctx));
        if (!r) return { report: null, reason: "no_data" };
        return {
          period: r.period,
          start: r.start,
          end: r.end,
          partial: r.partial,
          scores: r.dials.map((d) => ({ score: d.label, ...num(d.metric, 1), changeVsPrevious: d.delta })),
          averages: r.averages.map((a) => ({ label: a.label, unit: a.unit ?? null, ...num(a.metric, 1) })),
          trainingBalance: r.trainingBalance.value?.line ?? null,
          bestWorst: r.bestWorst,
          summary: r.insight,
        };
      },
    }),
    get_labs: tool({
      description: t("tool.get_labs"),
      inputSchema: z.object({ marker: z.enum(MARKERS.map((m) => m.key) as [string, ...string[]]).optional().describe(t("tool.get_labs.marker")) }),
      execute: async ({ marker }) => labsDigest(ctx, marker),
    }),
    get_blood_pressure: tool({
      description: t("tool.get_blood_pressure"),
      inputSchema: z.object({}),
      execute: async () => bloodPressureDigest(ctx),
    }),
    get_glucose: tool({
      description: t("tool.get_glucose"),
      inputSchema: z.object({}),
      execute: async () => glucoseDigest(ctx),
    }),
    get_cycle: tool({
      description: t("tool.get_cycle"),
      inputSchema: z.object({}),
      execute: async () => cycleDigest(ctx),
    }),
    get_heart_rhythm: tool({
      description: t("tool.get_heart_rhythm"),
      inputSchema: z.object({}),
      execute: async () => heartRhythmDigest(ctx),
    }),
    get_strength: tool({
      description: t("tool.get_strength"),
      inputSchema: z.object({}),
      execute: async () => strengthDigest(ctx),
    }),
    get_profile: tool({
      description: t("tool.get_profile"),
      inputSchema: z.object({}),
      execute: async () => {
        const p = ctx.profile;
        const age = Math.floor((Date.parse(todayOf(ctx)) - Date.parse(p.birthDate)) / (365.2425 * 86_400_000));
        return { age, sex: p.sex, maxHr: p.maxHr, timeZone: ctx.timeZone, firstDayWithData: await firstDay(ctx), today: todayOf(ctx), weekAgo: addDays(todayOf(ctx), -7) };
      },
    }),
  };
}

export type CoachTools = ReturnType<typeof coachTools>;

export type CoachOutputs = { [K in keyof CoachTools]: InferToolOutput<CoachTools[K]> };
