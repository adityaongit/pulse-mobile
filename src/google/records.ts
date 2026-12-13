// Google Health API data points to Pulse's health records (src/data/types.ts HealthRecord): ECG readings and
// irregular-rhythm notifications. Pure: no I/O. A point without a usable time is dropped and counted.
import type { HealthRecord } from "@/data/types";
import { localDay } from "@/lib/time";
import { encodeWaveform } from "./waveform";

type Interval = { startTime?: string; endTime?: string };
export type EcgPoint = {
  name?: string;
  electrocardiogram?: {
    interval?: Interval;
    resultClassification?: string;
    beatsPerMinuteAvg?: string | number;
    samplingFrequencyHertz?: number;
    millivoltsScalingFactor?: number;
    leadNumber?: number;
    waveformSamples?: number[];
  };
};
export type IrnPoint = {
  name?: string;
  irregularRhythmNotification?: {
    interval?: Interval;
    alertWindows?: { startTime?: string; endTime?: string; positive?: boolean; heartBeats?: { physicalTime?: string; beatsPerMinute?: number | string }[] }[];
  };
};

/** Electrocardiogram.ResultClassification, as Pulse keys it (queries/health.ts ECG_RESULT). */
export const ECG_RESULTS = ["RESULT_CLASSIFICATION_UNSPECIFIED", "NORMAL_SINUS_RHYTHM", "ATRIAL_FIBRILLATION", "INCONCLUSIVE", "INCONCLUSIVE_HIGH_HEART_RATE", "INCONCLUSIVE_LOW_HEART_RATE", "UNREADABLE", "NOT_ANALYZED"] as const;
/** The data type guide's example says SINUS_RHYTHM where the enum has NORMAL_SINUS_RHYTHM: read both. */
const ALIAS: Record<string, string> = { SINUS_RHYTHM: "NORMAL_SINUS_RHYTHM" };

const sec = (s: string | undefined) => {
  const t = s ? Date.parse(s) : NaN;
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
};
const num = (v: unknown) => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
/** The data point's own id (the last segment of its resource name), or null. */
const idOf = (name: string | undefined) => {
  const m = name?.match(/\/dataPoints\/([^/]+)$/);
  return m ? m[1]! : null;
};

export type Mapped = { rows: HealthRecord[]; rejected: number };

export function mapEcg(points: readonly unknown[], timeZone: string): Mapped {
  const rows: HealthRecord[] = [];
  let rejected = 0;
  for (const p of points as EcgPoint[]) {
    const e = p?.electrocardiogram;
    const ts = sec(e?.interval?.startTime);
    if (!e || ts === null) {
      rejected += 1;
      continue;
    }
    const raw = e.resultClassification ?? "RESULT_CLASSIFICATION_UNSPECIFIED";
    const bpm = num(e.beatsPerMinuteAvg);
    const hz = num(e.samplingFrequencyHertz);
    const scale = num(e.millivoltsScalingFactor);
    const samples = Array.isArray(e.waveformSamples) ? e.waveformSamples : [];
    // The trace is kept only with what it takes to draw it.
    const waveform = samples.length && hz && hz > 0 && scale && scale > 0 ? encodeWaveform(samples) : null;
    const end = sec(e.interval?.endTime);
    rows.push({
      id: `ecg:${idOf(p.name) ?? ts}`,
      kind: "ecg",
      ts,
      day: localDay(ts, timeZone),
      data: {
        result: ALIAS[raw] ?? raw,
        avgBpm: bpm !== null && bpm >= 20 && bpm <= 300 ? Math.round(bpm) : null,
        ...(end !== null && end > ts ? { endTs: end } : {}),
        ...(waveform ? { hz, scale, lead: num(e.leadNumber), waveform } : {}),
      },
    });
  }
  return { rows, rejected };
}

export type AlertWindow = { start: number; end: number; beats: { t: number; bpm: number }[] };

export function mapIrn(points: readonly unknown[], timeZone: string): Mapped {
  const rows: HealthRecord[] = [];
  let rejected = 0;
  for (const p of points as IrnPoint[]) {
    const n = p?.irregularRhythmNotification;
    const windows: AlertWindow[] = [];
    for (const w of n?.alertWindows ?? []) {
      const start = sec(w?.startTime);
      const end = sec(w?.endTime);
      if (start === null || end === null || end < start) continue;
      const beats = (w.heartBeats ?? []).flatMap((b) => {
        const t = sec(b?.physicalTime);
        const bpm = num(b?.beatsPerMinute);
        return t !== null && bpm !== null && bpm > 0 && bpm < 400 ? [{ t, bpm: Math.round(bpm) }] : [];
      });
      windows.push({ start, end, beats: beats.sort((a, b) => a.t - b.t) });
    }
    windows.sort((a, b) => a.start - b.start);
    const ts = sec(n?.interval?.startTime) ?? windows[0]?.start ?? null;
    if (!n || ts === null) {
      rejected += 1;
      continue;
    }
    const endTs = sec(n.interval?.endTime) ?? (windows.length ? Math.max(...windows.map((w) => w.end)) : ts);
    rows.push({ id: `irn:${idOf(p.name) ?? ts}`, kind: "irn", ts, day: localDay(ts, timeZone), data: { alertWindows: windows, endTs } });
  }
  return { rows, rejected };
}
