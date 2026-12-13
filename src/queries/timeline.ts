// Pulse-only: the day's timeline `/timeline?d=`, everything Pulse holds for one day in time order: the night and naps,
// workouts (imported, recorded in Pulse and not yet back from Health Connect, detected), what was logged (food with
// its glucose response, water, body, mood, symptoms, cycle, labs, trends), blood pressure and glucose readings, the
// longest high-stress run, and ECG and irregular-rhythm records. Read from the Store only; nothing is derived here
// that another screen doesn't show.
import type { MealResponse } from "@/core/algorithms/glucose";
import type { Phase } from "@/core/algorithms/cycle";
import { i18n } from "@/i18n/config";
import { behavior } from "@/lib/behaviors";
import { durationWords } from "@/lib/format";
import { addDays, localDay, localMidnight } from "@/lib/time";
import { activityHref, dayHref } from "@/lib/url";
import { LOG_TYPES, type LogType } from "./_lib";
import { detectedItem } from "./activityCost";
import { loadDays, timeline, type QueryCtx } from "./common";
import { cyclesOf, phaseOnDay } from "./cycle";
import { tagLabel } from "./drivers";
import { CGM_WINDOW_DAYS, mealResponsesOn, sensorOf } from "./glucose";
import { ECG_RESULT, NO_RESULT } from "./health";
import { describeEntry } from "./log";

export type TimelineKind = "sleep" | "nap" | "workout" | "detected" | "food" | "water" | "body" | "spo2" | "mood" | "symptom" | "cycle" | "labs" | "trend" | "bp" | "glucose" | "stress" | "ecg" | "irn";

export type TimelineEvent = {
  id: string;
  kind: TimelineKind;
  /** Unix seconds; a night starts the evening before. */
  ts: number;
  endTs: number | null;
  title: string;
  detail: string;
  href: string | null;
  /** A meal's glucose response, when a sensor covered it. */
  glucose?: MealResponse;
  /** Strength sets logged for a workout. */
  sets?: number;
};

export type TimelineVM = {
  day: string;
  today: string;
  timeZone: string;
  events: TimelineEvent[];
  /** The day's journal answers of yes (they have no time). */
  journal: string[];
  /** The cycle day and phase, for a profile with logged periods. */
  cycle: { day: number; phase: Phase | null } | null;
};

const KIND_OF: Record<LogType, TimelineKind> = {
  "hydration-log": "water",
  "nutrition-log": "food",
  weight: "body",
  "body-fat": "body",
  "oxygen-saturation": "spo2",
  moods: "mood",
  symptoms: "symptom",
  "menstrual-period": "cycle",
  "ovulation-test": "cycle",
  "lab-panel": "labs",
  "bp-trend": "trend",
  "ir-trend": "trend",
};

const HREF_OF: Partial<Record<LogType, (id: string) => string>> = {
  "hydration-log": () => "/nutrition",
  "nutrition-log": () => "/nutrition",
  weight: () => "/metric/weight",
  "body-fat": () => "/metric/body_fat",
  "oxygen-saturation": () => "/health/monitor",
  "menstrual-period": () => "/health/cycle",
  "ovulation-test": () => "/health/cycle",
  "lab-panel": (id) => `/labs/${encodeURIComponent(id)}`,
  "bp-trend": () => "/health/blood-pressure",
  "ir-trend": () => "/health/metabolic",
};

const tt = (key: string, o?: Record<string, unknown>) => i18n.t(`timeline:${key}` as never, o as never) as unknown as string;
const minutesOf = (fromS: number, toS: number) => Math.max(0, (toS - fromS) / 60);
/** Glucose in range (70–180 mg/dL), the consensus target (Battelino 2019). */
const IN_RANGE = [70, 180] as const;

export async function getTimeline(ctx: QueryCtx, day: string): Promise<TimelineVM> {
  const tz = ctx.timeZone;
  const today = ctx.today;
  const lo = localMidnight(day, tz);
  const hi = localMidnight(addDays(day, 1), tz);
  const at = (href: string) => dayHref(href, day, today);
  const [rows, entries, bp, glucose, records, recorded, sets, journal, tags, cycles, responses] = await Promise.all([
    loadDays(ctx, day, day),
    ctx.store.loggedEntriesOf(LOG_TYPES, lo, hi),
    ctx.store.allBloodPressure(),
    // The days before tell which readings are a sensor's (src/queries/glucose.ts sensorOf).
    ctx.store.glucoseReadings(localMidnight(addDays(day, -(CGM_WINDOW_DAYS - 1)), tz), hi),
    ctx.store.healthRecords(day),
    ctx.store.workouts.list(50, hi * 1000),
    ctx.store.workouts.setsSince(lo - 86_400),
    ctx.store.allJournal(),
    ctx.store.journalTags(),
    cyclesOf(ctx, day),
    mealResponsesOn(ctx, day),
  ]);
  const row = rows.get(day);
  const events: TimelineEvent[] = [];

  // Sets by workout; an imported workout also takes the sets of the Pulse recording it came back from.
  const setCount = new Map<string, number>();
  for (const s of sets) setCount.set(s.workoutId, (setCount.get(s.workoutId) ?? 0) + 1);
  const viaHc = new Map(recorded.filter((w) => w.hcId).map((w) => [w.hcId!, w.id]));
  const setsOf = (id: string) => (setCount.get(id) ?? 0) + (viaHc.has(id) ? (setCount.get(viaHc.get(id)!) ?? 0) : 0) || undefined;

  const items = await timeline(ctx, row, day);
  for (const it of items) {
    const ts = it.start / 1000;
    const endTs = it.end / 1000;
    if (it.kind === "activity") {
      const strain = it.strain.value;
      const detail = [durationWords(minutesOf(ts, endTs)), strain != null ? tt("detail.strain", { value: Math.round(strain) }) : null].filter(Boolean).join(" · ");
      events.push({ id: it.id, kind: "workout", ts, endTs, title: it.name, detail, href: activityHref(it.id), sets: setsOf(it.id) });
    } else {
      events.push({ id: it.id, kind: it.kind, ts, endTs, title: i18n.t(`ui:spanLabel.${it.kind}`), detail: durationWords(it.minutes), href: at("/sleep") });
    }
  }
  // A workout recorded in Pulse shows until it is back from Health Connect (Home's rule, RecordedActivities.tsx).
  const imported = items.filter((it) => it.kind === "activity");
  for (const w of recorded) {
    if (w.status !== "completed" || localDay(w.startedAt / 1000, tz) !== day) continue;
    const end = w.endedAt ?? w.updatedAt;
    if (w.hcId && imported.some((a) => a.id === w.hcId || (a.start < end && w.startedAt < a.end))) continue;
    events.push({ id: w.id, kind: "workout", ts: w.startedAt / 1000, endTs: end / 1000, title: i18n.t(`workouts:recorder.types.${w.type}`), detail: tt("detail.notSynced", { duration: durationWords(minutesOf(w.startedAt / 1000, end / 1000)) }), href: `/workout/${encodeURIComponent(w.id)}`, sets: setCount.get(w.id) });
  }
  for (const d of row?.detected ?? []) {
    const it = detectedItem(d);
    events.push({ id: `detected:${d.start}`, kind: "detected", ts: d.start, endTs: d.end, title: it.label, detail: tt("detail.detected", { duration: durationWords(minutesOf(d.start, d.end)) }), href: "/activities" });
  }

  for (const e of entries) {
    if (e.day !== day) continue;
    const type = e.type as LogType;
    if (!(type in KIND_OF)) continue;
    const { title, detail } = describeEntry(type, e.data);
    const href = HREF_OF[type];
    events.push({ id: e.id, kind: KIND_OF[type], ts: e.ts, endTs: null, title, detail, href: href ? at(href(e.id)) : null, glucose: responses.get(e.id) });
  }

  for (const r of bp) {
    if (r.day !== day) continue;
    events.push({ id: r.id, kind: "bp", ts: r.ts, endTs: null, title: tt("kind.bp"), detail: tt("detail.bp", { systolic: Math.round(r.systolicMmhg), diastolic: Math.round(r.diastolicMmhg) }), href: "/health/blood-pressure" });
  }

  // A sensor's day is one line (288 readings would bury the rest); single readings each get theirs.
  const isSensor = sensorOf(glucose);
  const mine = glucose.filter((g) => g.day === day);
  const sensor = mine.filter(isSensor);
  if (sensor.length) {
    const v = sensor.map((g) => g.mgdl);
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    const inRange = (100 * v.filter((x) => x >= IN_RANGE[0] && x <= IN_RANGE[1]).length) / v.length;
    const first = Math.min(...sensor.map((g) => g.ts));
    const last = Math.max(...sensor.map((g) => g.ts));
    events.push({ id: `glucose:${day}`, kind: "glucose", ts: first, endTs: last, title: tt("kind.glucoseSensor"), detail: tt("detail.glucoseDay", { count: v.length, mean: Math.round(mean), inRange: Math.round(inRange) }), href: "/health/glucose" });
  }
  for (const g of mine) if (!isSensor(g)) events.push({ id: g.id, kind: "glucose", ts: g.ts, endTs: null, title: tt("kind.glucose"), detail: tt("detail.glucose", { value: Math.round(g.mgdl) }), href: "/health/glucose" });

  const peak = row?.stress?.longestHigh;
  if (peak && peak.minutes >= 10) {
    events.push({ id: `stress:${day}`, kind: "stress", ts: peak.start, endTs: peak.start + peak.minutes * 60, title: tt("kind.stress"), detail: tt("detail.stress", { duration: durationWords(peak.minutes) }), href: at("/health/stress") });
  }

  for (const r of records) {
    if (r.day !== day) continue;
    if (r.kind === "ecg") {
      const d = r.data as { result?: string; avgBpm?: number | null };
      const result = (ECG_RESULT[d.result ?? ""] ?? NO_RESULT).label;
      const detail = d.avgBpm != null ? tt("detail.ecg", { result, bpm: d.avgBpm }) : tt("detail.ecgNoBpm", { result });
      events.push({ id: r.id, kind: "ecg", ts: r.ts, endTs: null, title: tt("kind.ecg"), detail, href: `/ecg?id=${encodeURIComponent(r.id)}` });
    } else if (r.kind === "irn") {
      const d = r.data as { alertWindows?: unknown[]; endTs?: number };
      events.push({ id: r.id, kind: "irn", ts: r.ts, endTs: d.endTs ?? null, title: tt("kind.irn"), detail: tt("detail.irn", { count: d.alertWindows?.length ?? 0 }), href: "/irn" });
    }
  }

  events.sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
  const labels = new Map(tags.map((t) => [t.tag, tagLabel(t.tag, t.label)]));
  const answers = journal.filter((e) => e.day === day && e.value > 0).map((e) => labels.get(e.tag) ?? behavior(e.tag)?.label ?? e.tag);
  const c = phaseOnDay(cycles, day);
  return { day, today, timeZone: tz, events, journal: answers, cycle: c && c.day <= 60 ? { day: c.day, phase: c.phase } : null };
}
