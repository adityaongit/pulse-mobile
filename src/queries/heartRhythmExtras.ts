// Pulse-only: an ECG reading's trace and its day's context, and the irregular-rhythm notifications with their alert
// windows and context. The records come from the Google Health API (src/google); the context from the scored days and
// the journal. Nothing here is a diagnosis: it places a reading beside the person's own numbers.
import type { HealthRecord } from "@/data/types";
import { behavior } from "@/lib/behaviors";
import { addDays } from "@/lib/time";
import { finite, loadDays } from "./common";
import type { QueryCtx } from "./ctx";
import { tagLabel } from "./drivers";

export type DayContext = {
  /** The day's resting HR (bpm). */
  restingHr: number | null;
  recovery: number | null;
  /** Last night's HRV (ms) and how Recovery read it against the person's baseline. */
  hrv: number | null;
  hrvVsUsual: "above" | "usual" | "below" | null;
  stress: number | null;
  /** The night ending that morning, minutes asleep. */
  sleepMin: number | null;
  /** Journal answers of yes the day before. */
  tags: string[];
};

/** |z| above this reads as above or below the usual HRV. */
const HRV_Z = 0.5;

/** Each day's context, read once for all of them. */
export async function contextsOf(ctx: QueryCtx, days: string[]): Promise<Map<string, DayContext>> {
  const out = new Map<string, DayContext>();
  if (!days.length) return out;
  const sorted = [...days].sort();
  const [rows, journal, tagRows] = await Promise.all([loadDays(ctx, sorted[0]!, sorted.at(-1)!), ctx.store.allJournal(), ctx.store.journalTags()]);
  const labels = new Map(tagRows.map((t) => [t.tag, tagLabel(t.tag, t.label)]));
  for (const day of days) {
    const r = rows.get(day);
    const z = r?.recovery?.hrvZ;
    const prev = addDays(day, -1);
    out.set(day, {
      restingHr: r?.rhr ?? null,
      recovery: r?.recovery?.value ?? null,
      hrv: r?.recovery?.inputs.hrv ?? null,
      hrvVsUsual: !finite(z) ? null : z > HRV_Z ? "above" : z < -HRV_Z ? "below" : "usual",
      stress: r?.stress?.average ?? null,
      sleepMin: r?.sleep?.main?.asleepMin ?? null,
      tags: journal.filter((e) => e.day === prev && e.value > 0).map((e) => labels.get(e.tag) ?? behavior(e.tag)?.label ?? e.tag),
    });
  }
  return out;
}

export type EcgTrace = { waveform: string; hz: number; scale: number };
export type EcgDetail = { trace: EcgTrace | null; context: DayContext };

/** An ECG reading's kept trace; null when the reading came without one. */
export function ecgTrace(r: HealthRecord): EcgTrace | null {
  const d = r.data as { waveform?: unknown; hz?: number | null; scale?: number | null };
  return typeof d.waveform === "string" && finite(d.hz) && d.hz > 0 && finite(d.scale) && d.scale > 0 ? { waveform: d.waveform, hz: d.hz, scale: d.scale } : null;
}

/** An ECG reading's kept trace (null when the reading came without one) and its day's context; null for an unknown id. */
export async function getEcgDetail(ctx: QueryCtx, id: string): Promise<EcgDetail | null> {
  const r = (await ctx.store.healthRecords()).find((x) => x.id === id && x.kind === "ecg");
  if (!r) return null;
  return { trace: ecgTrace(r), context: (await contextsOf(ctx, [r.day])).get(r.day)! };
}

export type IrnWindow = { start: number; end: number; bpm: number[]; minBpm: number | null; maxBpm: number | null };
export type IrnNotice = { id: string; ts: number; endTs: number; day: string; windows: IrnWindow[]; context: DayContext };

/** Every irregular-rhythm notification, newest first, with its alert windows and its day's context. */
export async function getIrnNotices(ctx: QueryCtx): Promise<IrnNotice[]> {
  const recs = (await ctx.store.healthRecords()).filter((x) => x.kind === "irn");
  const contexts = await contextsOf(ctx, [...new Set(recs.map((r) => r.day))]);
  return recs.map((r) => {
    const d = r.data as { alertWindows?: { start: number; end: number; beats?: { t: number; bpm: number }[] }[]; endTs?: number };
    const windows = (d.alertWindows ?? []).map((w) => {
      const bpm = (w.beats ?? []).map((b) => b.bpm).filter(finite);
      return { start: w.start, end: w.end, bpm, minBpm: bpm.length ? Math.min(...bpm) : null, maxBpm: bpm.length ? Math.max(...bpm) : null };
    });
    return { id: r.id, ts: r.ts, endTs: finite(d.endTs) ? d.endTs : r.ts, day: r.day, windows, context: contexts.get(r.day)! };
  });
}
