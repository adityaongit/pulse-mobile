// Pure mapping from Health Connect records to Pulse rows. No native imports: `react-native-health-connect` is
// referenced for its types only, and the two enum tables it exports are copied here (checked against the
// library's declarations at compile time) so this file and its tests run in plain Node.
//
// The rules mirror how the web app maps Google Health:
//   sleep   → one Session per SleepSession, `day` = local wake day, segments only for a full hypnogram; a staged
//             night with a stage Pulse can't place keeps its stage minutes as a summary
//   HR      → one HrSample per sample, deduped by second
//   steps   → interval counts spread over the minutes they cover, MAX across sources per minute, never the sum;
//             the day's total is the largest source's own total
//   metrics → one row per civil day, nightly values taken inside that day's main sleep
//   workouts→ one Exercise per ExerciseSession with active kcal and distance overlapping it
//   extras  → one DailyValue per day and catalogue key (floors, elevation, water, food, glucose, temperature)
//   log     → water, food and cycle records as read-only logged entries ("Logged in Fitbit")
import type { ReadType } from "@/health/connect";
import type {
  BloodPressureBodyPosition as LibBloodPressureBodyPosition,
  BloodPressureMeasurementLocation as LibBloodPressureMeasurementLocation,
  ExerciseType as LibExerciseType,
  MealType as LibMealType,
  MenstruationFlow as LibMenstruationFlow,
  OvulationTestResult as LibOvulationTestResult,
  RecordResult,
  SleepStageType as LibSleepStageType,
  Vo2MaxMeasurementMethod as LibVo2MaxMeasurementMethod,
} from "react-native-health-connect";

import type { LoggedEntryRow } from "@/data/store";
import type { BloodPressureQuality, BloodPressureReading, DailyValue, Exercise, HrSample, HrvSample, Metrics, Segment, Session, Stage, StepsMinute } from "@/data/types";
import { emptyMetrics } from "@/data/types";
import { addDays, localDay, localMidnight, localMinutes } from "@/lib/time";
import { finish, PAUSE_EVERY, type Steps } from "@/lib/yield";
import { MIN_EXERCISE_SEC, uniqueExercises } from "./exerciseDedup";
import { DEVICE_TYPE, RECORDING_METHOD } from "./origins";

// ───────────────────────────── enum tables (copied; tsc checks they match the library) ─────────────────────────────

export const SleepStageType = {
  UNKNOWN: 0,
  AWAKE: 1,
  SLEEPING: 2,
  OUT_OF_BED: 3,
  LIGHT: 4,
  DEEP: 5,
  REM: 6,
} as const;

export const BloodPressureBodyPosition = {
  UNKNOWN: 0,
  STANDING_UP: 1,
  SITTING_DOWN: 2,
  LYING_DOWN: 3,
  RECLINING: 4,
} as const;

export const BloodPressureMeasurementLocation = {
  UNKNOWN: 0,
  LEFT_WRIST: 1,
  RIGHT_WRIST: 2,
  LEFT_UPPER_ARM: 3,
  RIGHT_UPPER_ARM: 4,
} as const;

const _bpBodyPositionMatch: typeof LibBloodPressureBodyPosition = BloodPressureBodyPosition;
const _bpMeasurementLocationMatch: typeof LibBloodPressureMeasurementLocation = BloodPressureMeasurementLocation;
void _bpBodyPositionMatch;
void _bpMeasurementLocationMatch;

export const ExerciseType = {
  OTHER_WORKOUT: 0,
  BACK_EXTENSION: 1,
  BADMINTON: 2,
  BARBELL_SHOULDER_PRESS: 3,
  BASEBALL: 4,
  BASKETBALL: 5,
  BENCH_PRESS: 6,
  BENCH_SIT_UP: 7,
  BIKING: 8,
  BIKING_STATIONARY: 9,
  BOOT_CAMP: 10,
  BOXING: 11,
  BURPEE: 12,
  CALISTHENICS: 13,
  CRICKET: 14,
  CRUNCH: 15,
  DANCING: 16,
  DEADLIFT: 17,
  DUMBBELL_CURL_LEFT_ARM: 18,
  DUMBBELL_CURL_RIGHT_ARM: 19,
  DUMBBELL_FRONT_RAISE: 20,
  DUMBBELL_LATERAL_RAISE: 21,
  DUMBBELL_TRICEPS_EXTENSION_LEFT_ARM: 22,
  DUMBBELL_TRICEPS_EXTENSION_RIGHT_ARM: 23,
  DUMBBELL_TRICEPS_EXTENSION_TWO_ARM: 24,
  ELLIPTICAL: 25,
  EXERCISE_CLASS: 26,
  FENCING: 27,
  FOOTBALL_AMERICAN: 28,
  FOOTBALL_AUSTRALIAN: 29,
  FORWARD_TWIST: 30,
  FRISBEE_DISC: 31,
  GOLF: 32,
  GUIDED_BREATHING: 33,
  GYMNASTICS: 34,
  HANDBALL: 35,
  HIGH_INTENSITY_INTERVAL_TRAINING: 36,
  HIKING: 37,
  ICE_HOCKEY: 38,
  ICE_SKATING: 39,
  JUMPING_JACK: 40,
  JUMP_ROPE: 41,
  LAT_PULL_DOWN: 42,
  LUNGE: 43,
  MARTIAL_ARTS: 44,
  PADDLING: 46,
  PARAGLIDING: 47,
  PILATES: 48,
  PLANK: 49,
  RACQUETBALL: 50,
  ROCK_CLIMBING: 51,
  ROLLER_HOCKEY: 52,
  ROWING: 53,
  ROWING_MACHINE: 54,
  RUGBY: 55,
  RUNNING: 56,
  RUNNING_TREADMILL: 57,
  SAILING: 58,
  SCUBA_DIVING: 59,
  SKATING: 60,
  SKIING: 61,
  SNOWBOARDING: 62,
  SNOWSHOEING: 63,
  SOCCER: 64,
  SOFTBALL: 65,
  SQUASH: 66,
  SQUAT: 67,
  STAIR_CLIMBING: 68,
  STAIR_CLIMBING_MACHINE: 69,
  STRENGTH_TRAINING: 70,
  STRETCHING: 71,
  SURFING: 72,
  SWIMMING_OPEN_WATER: 73,
  SWIMMING_POOL: 74,
  TABLE_TENNIS: 75,
  TENNIS: 76,
  UPPER_TWIST: 77,
  VOLLEYBALL: 78,
  WALKING: 79,
  WATER_POLO: 80,
  WEIGHTLIFTING: 81,
  WHEELCHAIR: 82,
  YOGA: 83,
} as const;

export const MealType = {
  UNKNOWN: 0,
  BREAKFAST: 1,
  LUNCH: 2,
  DINNER: 3,
  SNACK: 4,
} as const;

export const MenstruationFlow = {
  UNKNOWN: 0,
  LIGHT: 1,
  MEDIUM: 2,
  HEAVY: 3,
} as const;

export const OvulationTestResult = {
  INCONCLUSIVE: 0,
  POSITIVE: 1,
  HIGH: 2,
  NEGATIVE: 3,
} as const;

export const Vo2MaxMeasurementMethod = {
  OTHER: 0,
  METABOLIC_CART: 1,
  HEART_RATE_RATIO: 2,
  COOPER_TEST: 3,
  MULTISTAGE_FITNESS_TEST: 4,
  ROCKPORT_FITNESS_TEST: 5,
} as const;

/**
 * VO2max methods that measure it (a lab's metabolic cart, or a field test: Cooper, multistage, Rockport), stored as
 * `vo2maxRun` and counted in full by Pulse Age. Heart-rate ratio and "other" (how a watch estimates it, Fitbit's
 * Cardio Fitness Score among them) are estimates, stored as `vo2maxDaily` and counted at half weight.
 */
const MEASURED_VO2_METHODS = new Set<number>([
  Vo2MaxMeasurementMethod.METABOLIC_CART,
  Vo2MaxMeasurementMethod.COOPER_TEST,
  Vo2MaxMeasurementMethod.MULTISTAGE_FITNESS_TEST,
  Vo2MaxMeasurementMethod.ROCKPORT_FITNESS_TEST,
]);

// Compile-time drift guards: every table must be identical to the library's (values are never emitted).
const _sleepStagesMatch: typeof LibSleepStageType = SleepStageType;
const _exerciseTypesMatch: typeof LibExerciseType = ExerciseType;
const _mealTypesMatch: typeof LibMealType = MealType;
const _flowsMatch: typeof LibMenstruationFlow = MenstruationFlow;
const _ovulationResultsMatch: typeof LibOvulationTestResult = OvulationTestResult;
const _vo2MethodsMatch: typeof LibVo2MaxMeasurementMethod = Vo2MaxMeasurementMethod;
void _vo2MethodsMatch;
void _sleepStagesMatch;
void _exerciseTypesMatch;
void _mealTypesMatch;
void _flowsMatch;
void _ovulationResultsMatch;

export type ExerciseTypeName = keyof typeof ExerciseType;

const exerciseTypeNames = new Map<number, ExerciseTypeName>(
  (Object.keys(ExerciseType) as ExerciseTypeName[]).map((k) => [ExerciseType[k], k]),
);

/** The `ExerciseType` key for a numeric exercise type; unknown codes read as OTHER_WORKOUT. */
export const exerciseTypeName = (code: number): ExerciseTypeName => exerciseTypeNames.get(code) ?? "OTHER_WORKOUT";

// ───────────────────────────── input ─────────────────────────────

export type SleepSessionRecord = RecordResult<"SleepSession">;
export type HeartRateRecord = RecordResult<"HeartRate">;
export type RestingHeartRateRecord = RecordResult<"RestingHeartRate">;
export type HrvRecord = RecordResult<"HeartRateVariabilityRmssd">;
export type RespiratoryRateRecord = RecordResult<"RespiratoryRate">;
export type OxygenSaturationRecord = RecordResult<"OxygenSaturation">;
export type SkinTemperatureRecord = RecordResult<"SkinTemperature">;
export type StepsRecord = RecordResult<"Steps">;
export type DistanceRecord = RecordResult<"Distance">;
export type ExerciseSessionRecord = RecordResult<"ExerciseSession">;
export type TotalCaloriesRecord = RecordResult<"TotalCaloriesBurned">;
export type ActiveCaloriesRecord = RecordResult<"ActiveCaloriesBurned">;
export type Vo2MaxRecord = RecordResult<"Vo2Max">;
export type WeightRecord = RecordResult<"Weight">;
export type BodyFatRecord = RecordResult<"BodyFat">;
export type LeanBodyMassRecord = RecordResult<"LeanBodyMass">;
export type FloorsClimbedRecord = RecordResult<"FloorsClimbed">;
export type ElevationGainedRecord = RecordResult<"ElevationGained">;
export type HydrationRecord = RecordResult<"Hydration">;
export type NutritionRecord = RecordResult<"Nutrition">;
export type BloodGlucoseRecord = RecordResult<"BloodGlucose">;
export type BloodPressureRecord = RecordResult<"BloodPressure">;
export type BodyTemperatureRecord = RecordResult<"BodyTemperature">;

export type BloodPressureInputRecord = Omit<Partial<BloodPressureRecord>, "systolic" | "diastolic" | "bodyPosition" | "measurementLocation" | "metadata"> & {
  id?: string;
  time?: string;
  startTime?: string;
  systolic?: number | { inMillimetersOfMercury?: number; value?: number };
  diastolic?: number | { inMillimetersOfMercury?: number; value?: number };
  bodyPosition?: number | string | null;
  measurementLocation?: number | string | null;
  recordingMethod?: number | string | null;
  quality?: BloodPressureQuality;
  sourcePlatform?: string | null;
  sourceApplication?: string | null;
  sourceDevice?: string | null;
  metadata?: {
    id?: string;
    clientRecordId?: string | null;
    dataOrigin?: string;
    recordingMethod?: number;
    device?: {
      manufacturer?: string | null;
      model?: string | null;
      type?: number | string | null;
    };
  };
};
/**
 * The library types it as instantaneous (`time`), but Health Connect's MenstruationPeriodRecord is an interval and the
 * native bridge sends `startTime`/`endTime`; both shapes are read.
 */
export type MenstruationPeriodRecord = Partial<RecordResult<"MenstruationPeriod">> & { startTime?: string; endTime?: string };
export type MenstruationFlowRecord = RecordResult<"MenstruationFlow">;
export type IntermenstrualBleedingRecord = RecordResult<"IntermenstrualBleeding">;
export type OvulationTestRecord = RecordResult<"OvulationTest">;

/** Everything one sync read, keyed by record type. Every list is optional so callers (and tests) pass what they have. */
export type HealthInput = {
  SleepSession?: SleepSessionRecord[];
  HeartRate?: HeartRateRecord[];
  RestingHeartRate?: RestingHeartRateRecord[];
  HeartRateVariabilityRmssd?: HrvRecord[];
  RespiratoryRate?: RespiratoryRateRecord[];
  OxygenSaturation?: OxygenSaturationRecord[];
  SkinTemperature?: SkinTemperatureRecord[];
  Steps?: StepsRecord[];
  Distance?: DistanceRecord[];
  ExerciseSession?: ExerciseSessionRecord[];
  TotalCaloriesBurned?: TotalCaloriesRecord[];
  ActiveCaloriesBurned?: ActiveCaloriesRecord[];
  Vo2Max?: Vo2MaxRecord[];
  Weight?: WeightRecord[];
  BodyFat?: BodyFatRecord[];
  LeanBodyMass?: LeanBodyMassRecord[];
  FloorsClimbed?: FloorsClimbedRecord[];
  ElevationGained?: ElevationGainedRecord[];
  Hydration?: HydrationRecord[];
  Nutrition?: NutritionRecord[];
  BloodGlucose?: BloodGlucoseRecord[];
  BloodPressure?: (BloodPressureRecord | BloodPressureInputRecord)[];
  BodyTemperature?: BodyTemperatureRecord[];
  MenstruationPeriod?: MenstruationPeriodRecord[];
  MenstruationFlow?: MenstruationFlowRecord[];
  IntermenstrualBleeding?: IntermenstrualBleedingRecord[];
  OvulationTest?: OvulationTestRecord[];
};

export type MappedRecords = {
  metrics: Metrics[];
  sessions: Session[];
  segments: Segment[];
  exercises: Exercise[];
  hr: HrSample[];
  hrv: HrvSample[];
  steps: StepsMinute[];
  dailyValues: DailyValue[];
  /** Water, food and cycle records as read-only log entries (`source: "health_connect"`). */
  externalEntries: LoggedEntryRow[];
  bloodPressure: BloodPressureReading[];
};

// ───────────────────────────── helpers ─────────────────────────────

/** Unix seconds from an ISO instant (Health Connect gives millisecond precision). */
export const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);

export const MIN_SLEEP_SEC = 20 * 60;
export { MIN_EXERCISE_SEC } from "./exerciseDedup";

type Interval = { startTs: number; endTs: number };

const interval = (r: { startTime: string; endTime: string }): Interval => ({ startTs: ts(r.startTime), endTs: ts(r.endTime) });

/** Seconds that [a) and [b) share. */
const overlapSec = (a: Interval, b: Interval) => Math.max(0, Math.min(a.endTs, b.endTs) - Math.max(a.startTs, b.startTs));

/** Share of `r` inside `window` (1 for a zero-length record that starts inside it). */
function overlapShare(r: Interval, window: Interval) {
  const len = r.endTs - r.startTs;
  if (len <= 0) return r.startTs >= window.startTs && r.startTs < window.endTs ? 1 : 0;
  return overlapSec(r, window) / len;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round1 = (x: number) => Math.round(x * 10) / 10;
const round2 = (x: number) => Math.round(x * 100) / 100;

/** `{ day, share }` for every local day an interval touches, shares summing to 1. */
function spreadOverDays(r: Interval, tz: string): { day: string; share: number }[] {
  const first = localDay(r.startTs, tz);
  if (r.endTs <= r.startTs) return [{ day: first, share: 1 }];
  const out: { day: string; share: number }[] = [];
  for (let day = first; ; day = addDays(day, 1)) {
    const window = { startTs: localMidnight(day, tz), endTs: localMidnight(addDays(day, 1), tz) };
    const share = overlapShare(r, window);
    if (share > 0) out.push({ day, share });
    if (window.endTs >= r.endTs) break;
  }
  return out;
}

/** The local window [00:00, 12:00) of `day`: where a night's readings land when no sleep session exists. */
function morningWindow(day: string, tz: string): Interval {
  const startTs = localMidnight(day, tz);
  return { startTs, endTs: startTs + 12 * 3600 };
}

const inside = (t: number, w: Interval) => t >= w.startTs && t < w.endTs;
/** A night's window runs two minutes past the sleep's end: Fitbit stamps its one HRV value for the night at wake, and a
 * value can be written a moment later. */
const NIGHT_GRACE_S = 120;
/** Whether `t` counts for the sleep `w`: from its start through NIGHT_GRACE_S past its end, both ends included. */
const inNightWindow = (t: number, w: Interval) => t >= w.startTs && t <= w.endTs + NIGHT_GRACE_S;
/**
 * How long after wake a watch may write the night's one HRV value (#123): some write it minutes after the sleep's end,
 * which after noon fell outside both the night's window and the morning fallback.
 * ponytail: a fixed 3 h, short of an evening spot check; widen it if phones show later writes.
 */
const HRV_AFTER_WAKE_S = 3 * 3600;

// The loops that grow with the records read (a day's heart-rate samples, a window of per-minute calorie records) are
// generators that pause at a `yield` every PAUSE_EVERY items, so the sync can give the JS thread back between pauses
// (sync.ts runs them with sliced(), src/lib/yield.ts). The exported functions run them straight through with finish(),
// so the results are the same either way.

// ───────────────────────────── sleep ─────────────────────────────

/** Health Connect's STAGE_TYPE_AWAKE_IN_BED (API 34+); the library's constants stop at REM. */
export const AWAKE_IN_BED = 7;

// Out of bed and awake in bed are both awake time in a full hypnogram (Fitbit writes them inside staged nights), so
// they keep the night staged; only SLEEPING (no stage known) and UNKNOWN make it a summary-only night.
const stageNames: Partial<Record<number, Stage>> = {
  [SleepStageType.AWAKE]: "awake",
  [SleepStageType.OUT_OF_BED]: "awake",
  [AWAKE_IN_BED]: "awake",
  [SleepStageType.LIGHT]: "light",
  [SleepStageType.DEEP]: "deep",
  [SleepStageType.REM]: "rem",
};

/** Stages that count as awake when the hypnogram is incomplete. */
const awakeLike = new Set<number>([SleepStageType.AWAKE, SleepStageType.OUT_OF_BED, AWAKE_IN_BED]);

export function mapSleep(records: SleepSessionRecord[], tz: string): { sessions: Session[]; segments: Segment[] } {
  const sessions: Session[] = [];
  const segments: Segment[] = [];

  for (const r of records) {
    const { startTs, endTs } = interval(r);
    if (endTs - startTs < MIN_SLEEP_SEC) continue;
    const id = r.metadata?.id ?? `hc-sleep-${startTs}-${endTs}`;
    const stages = (r.stages ?? []).filter((s) => ts(s.endTime) > ts(s.startTime));
    const full = stages.length > 0 && stages.every((s) => stageNames[s.stage] !== undefined);

    const base = { id, day: localDay(endTs, tz), startTs, endTs, isMain: false, processed: true };
    if (full) {
      const sec: Record<Stage, number> = { awake: 0, light: 0, deep: 0, rem: 0 };
      for (const s of stages) {
        const stage = stageNames[s.stage] as Stage;
        const a = ts(s.startTime);
        const b = ts(s.endTime);
        sec[stage] += b - a;
        segments.push({ sessionId: id, startTs: a, endTs: b, stage });
      }
      const m = (k: Stage) => Math.round(sec[k] / 60);
      sessions.push({
        ...base,
        stagesStatus: "SUCCEEDED",
        asleepMin: m("light") + m("deep") + m("rem"),
        awakeMin: m("awake"),
        deepMin: m("deep"),
        lightMin: m("light"),
        remMin: m("rem"),
      });
    } else {
      let asleepSec = 0;
      let awakeSec = 0;
      const sec = { light: 0, deep: 0, rem: 0 };
      for (const s of stages) {
        const d = ts(s.endTime) - ts(s.startTime);
        if (awakeLike.has(s.stage)) awakeSec += d;
        else asleepSec += d;
        const named = stageNames[s.stage];
        if (named === "light" || named === "deep" || named === "rem") sec[named] += d;
      }
      // A night the source did stage (it has deep or REM) but with a stage Pulse can't place (SLEEPING, UNKNOWN) is
      // what the web gets from Google as stagesStatus SUCCEEDED with an unreadable stage: no hypnogram (no segments),
      // but the stage minutes stay as the night's summary and the night still gets a Recovery. Dropping them made the
      // whole night unstaged: its restorative part scored 0 and Recovery said "no HRV" over one stray segment.
      const staged = sec.deep > 0 || sec.rem > 0;
      const m = (x: number) => (staged ? Math.round(x / 60) : null);
      sessions.push({
        ...base,
        stagesStatus: staged ? "SUCCEEDED" : null,
        asleepMin: Math.round((stages.length ? asleepSec : endTs - startTs) / 60),
        awakeMin: Math.round(awakeSec / 60),
        deepMin: m(sec.deep),
        lightMin: m(sec.light),
        remMin: m(sec.rem),
      });
    }
  }

  const nights = joinNightParts(dropOverlapping(sessions), segments, tz);

  // The longest session of each wake day is the night's sleep; the rest are naps.
  const longest = new Map<string, Session>();
  for (const s of nights.sessions) {
    const cur = longest.get(s.day);
    if (!cur || s.endTs - s.startTs > cur.endTs - cur.startTs) longest.set(s.day, s);
  }
  for (const s of longest.values()) s.isMain = true;

  return nights;
}

/**
 * The same sleep written by two apps (a Samsung watch and a Fitbit both on overnight, #121): of sessions that overlap,
 * only the longest is kept (the first record on a tie), so a night isn't counted again as a nap on top of it.
 */
function dropOverlapping(sessions: Session[]): Session[] {
  const kept: Session[] = [];
  const byLength = sessions.map((s, i) => ({ s, i })).sort((a, b) => b.s.endTs - b.s.startTs - (a.s.endTs - a.s.startTs) || a.i - b.i);
  for (const { s } of byLength) if (!kept.some((k) => s.startTs < k.endTs && k.startTs < s.endTs)) kept.push(s);
  return kept;
}

/** Longest awake stretch inside one night, and the local hours [22:00, 06:00) it has to start in. */
const NIGHT_GAP_SEC = 3 * 3600;
const nightGap = (startTs: number, tz: string) => {
  const m = localMinutes(startTs, tz);
  return m >= 22 * 60 || m < 6 * 60;
};

/**
 * One night written as parts (asleep 23:00–02:00, awake, asleep 04:00–08:00, #122): Google Health shows one broken night,
 * Health Connect holds a session per part. A part that starts within three hours of the previous part's end, where that
 * end falls between 22:00 and 06:00 local, joins it: one session from the first start to the last end, under the first
 * part's id, the gap counted awake. Stage minutes and the hypnogram stay only when every part had them.
 * ponytail: fixed hours and gap; a night-shift sleeper's broken day sleep stays in parts.
 */
function joinNightParts(sessions: Session[], segments: Segment[], tz: string): { sessions: Session[]; segments: Segment[] } {
  const ordered = [...sessions].sort((a, b) => a.startTs - b.startTs);
  const segsOf = new Map<string, Segment[]>();
  for (const g of segments) segsOf.set(g.sessionId, [...(segsOf.get(g.sessionId) ?? []), g]);
  const out: Session[] = [];
  const outSegs = new Map<string, Segment[]>();
  const sum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);
  for (const s of ordered) {
    const prev = out.at(-1);
    const gap = prev ? s.startTs - prev.endTs : Infinity;
    if (!prev || gap < 0 || gap > NIGHT_GAP_SEC || !nightGap(prev.endTs, tz)) {
      out.push({ ...s });
      outSegs.set(s.id, segsOf.get(s.id) ?? []);
      continue;
    }
    const staged = prev.stagesStatus === "SUCCEEDED" && s.stagesStatus === "SUCCEEDED";
    const prevSegs = outSegs.get(prev.id) ?? [];
    const sSegs = segsOf.get(s.id) ?? [];
    outSegs.set(prev.id, prevSegs.length && sSegs.length
      ? [...prevSegs, { sessionId: prev.id, startTs: prev.endTs, endTs: s.startTs, stage: "awake" }, ...sSegs.map((g) => ({ ...g, sessionId: prev.id }))]
      : []);
    Object.assign(prev, {
      day: s.day,
      endTs: s.endTs,
      stagesStatus: staged ? "SUCCEEDED" : null,
      asleepMin: sum(prev.asleepMin, s.asleepMin),
      awakeMin: sum(sum(prev.awakeMin, s.awakeMin), Math.round(gap / 60)),
      deepMin: staged ? sum(prev.deepMin, s.deepMin) : null,
      lightMin: staged ? sum(prev.lightMin, s.lightMin) : null,
      remMin: staged ? sum(prev.remMin, s.remMin) : null,
    });
  }
  return { sessions: out, segments: out.flatMap((s) => outSegs.get(s.id) ?? []) };
}

// ───────────────────────────── heart rate ─────────────────────────────

/**
 * Every HRV reading (RMSSD, ms), one per second, last wins, in time order: the Pulse engine labels each by sleep stage
 * (Recovery's sleep-window mean, Stress during sleep), so the nightly mean on Metrics is not enough.
 */
export function mapHrv(records: HrvRecord[]): HrvSample[] {
  const bySecond = new Map<number, number>();
  for (const r of records) if (Number.isFinite(r.heartRateVariabilityMillis) && r.heartRateVariabilityMillis > 0) bySecond.set(ts(r.time), r.heartRateVariabilityMillis);
  return [...bySecond].sort((a, b) => a[0] - b[0]).map(([t, ms]) => ({ ts: t, ms }));
}

/** One sample per second, last wins; `clip` keeps only samples with clip.startTs <= ts < clip.endTs. */
export function mapHr(records: HeartRateRecord[], clip?: Interval): HrSample[] {
  return finish(mapHrSteps(records, clip));
}

/** mapHr, pausing as it goes. */
export function* mapHrSteps(records: HeartRateRecord[], clip?: Interval): Steps<HrSample[]> {
  const byTs = new Map<number, number>();
  let n = 0;
  for (const r of records) {
    for (const s of r.samples ?? []) {
      if (++n % PAUSE_EVERY === 0) yield;
      if (!(s.beatsPerMinute > 0)) continue;
      const t = ts(s.time);
      if (clip && !inside(t, clip)) continue;
      byTs.set(t, s.beatsPerMinute);
    }
  }
  return [...byTs].map(([t, bpm]) => ({ ts: t, bpm })).sort((a, b) => a.ts - b.ts);
}

// ───────────────────────────── steps ─────────────────────────────

/**
 * A record's source: its app and its device, as Pulse's web keys steps by platform, device and package. One app can
 * write from two devices (a band and the phone), which count the same walk. Measured totals (steps, distance, calories,
 * floors, elevation) take the largest source, never the sum of sources.
 */
type Sourced = { metadata?: { dataOrigin?: string; device?: { manufacturer?: string; model?: string; type?: number } } };

const sourceOf = (r: Sourced) => {
  const d = r.metadata?.device;
  return [r.metadata?.dataOrigin ?? "", d?.manufacturer ?? "", d?.model ?? "", d?.type ?? ""].join("|");
};

/** Per source, each record's count split evenly over the whole minutes it touches and summed per minute. */
function stepsBySource(records: StepsRecord[], clip?: Interval): Map<string, Map<number, number>> {
  const perSource = new Map<string, Map<number, number>>();
  for (const r of records) {
    if (!(r.count > 0)) continue;
    const { startTs, endTs } = interval(r);
    const first = Math.floor(startTs / 60) * 60;
    const last = endTs > startTs ? Math.ceil(endTs / 60) * 60 - 60 : first;
    const n = (last - first) / 60 + 1;
    const share = r.count / n;
    const source = sourceOf(r);
    let mins = perSource.get(source);
    if (!mins) perSource.set(source, (mins = new Map()));
    for (let m = first; m <= last; m += 60) {
      if (clip && !inside(m, clip)) continue;
      mins.set(m, (mins.get(m) ?? 0) + share);
    }
  }
  return perSource;
}

/**
 * Like Pulse's mapStepsMinutes: each record's count is split evenly over the whole minutes it touches, summed
 * within a source (app and device), then the MAX across sources is taken per minute (phone and watch both count the
 * same steps). Only for movement gating and the derived minutes, as on the web: the day's total is stepsPerDay.
 * `clip` keeps only minutes with clip.startTs <= ts < clip.endTs.
 */
export function mapSteps(records: StepsRecord[], clip?: Interval): StepsMinute[] {
  const best = new Map<number, number>();
  for (const mins of stepsBySource(records, clip).values()) {
    for (const [m, v] of mins) best.set(m, Math.max(best.get(m) ?? 0, v));
  }
  return [...best].map(([t, v]) => ({ ts: t, v })).sort((a, b) => a.ts - b.ts);
}

/**
 * The per-minute steps of the source with the most steps inside `clip` (ties: the first source key in byte order), for
 * the derived activity minutes (derive.ts). Unlike mapSteps' max across sources, a coarse source can't spread its
 * counts over minutes the main one saw as still. Read a day at a time, this is the source stepsPerDay counts for it.
 */
export function largestSourceSteps(records: StepsRecord[], clip?: Interval): StepsMinute[] {
  let best: { key: string; total: number; mins: Map<number, number> } | null = null;
  for (const [key, mins] of [...stepsBySource(records, clip)].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    let total = 0;
    for (const v of mins.values()) total += v;
    if (!best || total > best.total) best = { key, total, mins };
  }
  return best ? [...best.mins].filter(([, v]) => v > 0).map(([t, v]) => ({ ts: t, v })).sort((a, b) => a.ts - b.ts) : [];
}

/**
 * Steps per civil day: the largest source's own total for the day, as the web takes Fitbit's daily roll-up. Summing
 * the per-minute maxima instead over-counts whenever sources split steps differently: a band's 600 steps in five
 * minutes against the phone's same 600 as one hourly record read as 5 × 120 + 55 × 10 = 1,150. Pass the same `clip` as
 * to mapSteps when reading a day at a time.
 */
export function stepsPerDay(records: StepsRecord[], tz: string, clip?: Interval): Map<string, number> {
  return finish(stepsPerDaySteps(records, tz, clip));
}

/** stepsPerDay, pausing as it goes: a local day per minute is an Intl call each. */
export function* stepsPerDaySteps(records: StepsRecord[], tz: string, clip?: Interval): Steps<Map<string, number>> {
  const out = new Map<string, number>();
  let n = 0;
  for (const mins of stepsBySource(records, clip).values()) {
    const days = new Map<string, number>();
    for (const [m, v] of mins) {
      if (++n % PAUSE_EVERY === 0) yield;
      const day = localDay(m, tz);
      days.set(day, (days.get(day) ?? 0) + v);
    }
    for (const [day, v] of days) out.set(day, Math.max(out.get(day) ?? 0, v));
  }
  return out;
}

// ───────────────────────────── exercises ─────────────────────────────

export function mapExercises(
  sessions: ExerciseSessionRecord[],
  activeCalories: ActiveCaloriesRecord[] = [],
  distance: DistanceRecord[] = [],
  tz: string,
  totalCalories: TotalCaloriesRecord[] = [],
): Exercise[] {
  return finish(mapExercisesSteps(sessions, activeCalories, distance, tz, totalCalories));
}

/** mapExercises, pausing as it goes: every workout reads the calorie and distance records that can touch it. */
export function* mapExercisesSteps(
  sessions: ExerciseSessionRecord[],
  activeCalories: ActiveCaloriesRecord[] = [],
  distance: DistanceRecord[] = [],
  tz: string,
  totalCalories: TotalCaloriesRecord[] = [],
): Steps<Exercise[]> {
  const out: Exercise[] = [];
  let n = 0;
  // Each record set by start, so a workout reads only the records that can touch it (per-minute calories run to
  // hundreds of thousands over the window): those starting from the set's longest record before it until its end.
  const byStart = function* <T extends { startTime: string; endTime: string } & Sourced>(records: T[]) {
    const xs: { r: T; w: Interval }[] = [];
    for (const r of records) {
      if (++n % PAUSE_EVERY === 0) yield;
      xs.push({ r, w: interval(r) });
    }
    xs.sort((a, b) => a.w.startTs - b.w.startTs);
    return { xs, maxLen: xs.reduce((m, x) => Math.max(m, x.w.endTs - x.w.startTs), 0) };
  };
  const active = yield* byStart(activeCalories);
  const total = yield* byStart(totalCalories);
  const dist = yield* byStart(distance);
  for (const r of yield* uniqueExercises(sessions)) {
    const w = interval(r);
    if (w.endTs - w.startTs < MIN_EXERCISE_SEC) continue;
    // The workout's share of each record, summed within a source; the largest source wins (band and phone both measure).
    const largest = function* <T extends Sourced>(set: { xs: { r: T; w: Interval }[]; maxLen: number }, value: (r: T) => number): Steps<number | null> {
      const bySource = new Map<string, number>();
      let i = 0;
      for (let hi = set.xs.length; i < hi; ) {
        const m = (i + hi) >> 1;
        if (set.xs[m].w.startTs < w.startTs - set.maxLen) i = m + 1;
        else hi = m;
      }
      for (; i < set.xs.length && set.xs[i].w.startTs < w.endTs; i++) {
        if (++n % PAUSE_EVERY === 0) yield;
        const { r, w: rw } = set.xs[i];
        const share = overlapShare(rw, w);
        if (share > 0) bySource.set(sourceOf(r), (bySource.get(sourceOf(r)) ?? 0) + value(r) * share);
      }
      return bySource.size ? Math.max(...bySource.values()) : null;
    };
    // Calories (#149): the larger of the active and the total calories over the workout, as Google Health and Health
    // Connect show a workout's total. A source writing coarse active records shares only a sliver of each with the
    // workout, while the app that recorded it writes the total over the session itself.
    const activeKcal = yield* largest(active, (c) => c.energy.inKilocalories);
    const totalKcal = yield* largest(total, (c) => c.energy.inKilocalories);
    const kcal = activeKcal === null && totalKcal === null ? null : Math.max(activeKcal ?? 0, totalKcal ?? 0);
    const metres = yield* largest(dist, (d) => d.distance.inMeters);
    out.push({
      id: r.metadata?.id ?? `hc-exercise-${w.startTs}-${w.endTs}`,
      day: localDay(w.startTs, tz),
      startTs: w.startTs,
      endTs: w.endTs,
      type: exerciseTypeName(r.exerciseType),
      name: r.title?.trim() || null,
      calories: kcal === null ? null : Math.round(kcal),
      distanceM: metres === null ? null : Math.round(metres),
    });
  }
  return out.sort((a, b) => a.startTs - b.startTs);
}

// ───────────────────────────── daily values ─────────────────────────────

/**
 * Per-day totals of interval records, each record pro-rated over the local days it spans. `measured`: a quantity
 * several sources measure at once (distance, calories, floors, elevation), so each source is totalled on its own and
 * the largest wins, as for steps; otherwise (logged water and food) every record adds.
 */
function* sumPerDay<T extends { startTime: string; endTime: string } & Sourced>(
  records: T[],
  value: (r: T) => number,
  tz: string,
  measured = false,
): Steps<Map<string, number>> {
  const bySource = new Map<string, Map<string, number>>();
  let n = 0;
  for (const r of records) {
    if (++n % PAUSE_EVERY === 0) yield;
    const v = value(r);
    if (!(v > 0)) continue;
    const key = measured ? sourceOf(r) : "";
    let days = bySource.get(key);
    if (!days) bySource.set(key, (days = new Map()));
    for (const { day, share } of spreadOverDays(interval(r), tz)) days.set(day, (days.get(day) ?? 0) + v * share);
  }
  const out = new Map<string, number>();
  for (const days of bySource.values()) for (const [day, v] of days) out.set(day, Math.max(out.get(day) ?? 0, v));
  return out;
}

/** Per-day means of instantaneous readings (glucose, temperature); readings at or below zero are bad data and skipped. */
function meanPerDay<T extends { time: string }>(records: T[], value: (r: T) => number, tz: string) {
  const acc = new Map<string, { sum: number; n: number }>();
  for (const r of records) {
    const v = value(r);
    if (!(v > 0)) continue;
    const day = localDay(ts(r.time), tz);
    const a = acc.get(day) ?? { sum: 0, n: 0 };
    a.sum += v;
    a.n++;
    acc.set(day, a);
  }
  return new Map([...acc].map(([day, a]) => [day, a.sum / a.n]));
}

/**
 * The web's extra-metric keys and units (its EXTRA map over Google's roll-ups): distance km (2 dp), active calories
 * kcal, floors, elevation m, water ml, calories eaten kcal, protein / carbs / fat g, glucose mg/dL and core temperature
 * °C as day means. Interval records are pro-rated over the local days they span; measured totals take the largest
 * source (sumPerDay); a nutrient a food log lacks (the bridge sends 0 for it) adds nothing.
 */
export function mapDailyValues(input: HealthInput, tz: string): DailyValue[] {
  return finish(mapDailyValuesSteps(input, tz));
}

/** mapDailyValues, pausing as it goes. */
/** The daily keys mapDailyValuesSteps writes, each with the Health Connect type it sums: a sync replaces a key over its window when it read that type, so a day the source emptied loses its value. */
export const SOURCE_DAILY_KEYS: Readonly<Record<string, ReadType>> = {
  distance: "Distance",
  active_calories: "ActiveCaloriesBurned",
  floors: "FloorsClimbed",
  elevation: "ElevationGained",
  water: "Hydration",
  calories_in: "Nutrition",
  protein: "Nutrition",
  carbs: "Nutrition",
  fat: "Nutrition",
  glucose: "BloodGlucose",
  core_temp: "BodyTemperature",
};

export function* mapDailyValuesSteps(input: HealthInput, tz: string): Steps<DailyValue[]> {
  const out: DailyValue[] = [];
  const push = (days: Map<string, number>, key: string, fmt: (v: number) => number) => {
    for (const [day, v] of days) out.push({ day, key, value: fmt(v) });
  };
  const nutrition = input.Nutrition ?? [];
  push(yield* sumPerDay(input.Distance ?? [], (r) => r.distance.inMeters, tz, true), "distance", (v) => Math.round(v / 10) / 100);
  push(yield* sumPerDay(input.ActiveCaloriesBurned ?? [], (r) => r.energy.inKilocalories, tz, true), "active_calories", Math.round);
  push(yield* sumPerDay(input.FloorsClimbed ?? [], (r) => r.floors, tz, true), "floors", round1);
  push(yield* sumPerDay(input.ElevationGained ?? [], (r) => r.elevation.inMeters, tz, true), "elevation", round1);
  push(yield* sumPerDay(input.Hydration ?? [], (r) => r.volume.inMilliliters, tz), "water", Math.round);
  push(yield* sumPerDay(nutrition, (r) => r.energy?.inKilocalories ?? 0, tz), "calories_in", Math.round);
  push(yield* sumPerDay(nutrition, (r) => r.protein?.inGrams ?? 0, tz), "protein", round1);
  push(yield* sumPerDay(nutrition, (r) => r.totalCarbohydrate?.inGrams ?? 0, tz), "carbs", round1);
  push(yield* sumPerDay(nutrition, (r) => r.totalFat?.inGrams ?? 0, tz), "fat", round1);
  push(meanPerDay(input.BloodGlucose ?? [], (r) => r.level.inMilligramsPerDeciliter, tz), "glucose", round1);
  push(meanPerDay(input.BodyTemperature ?? [], (r) => r.temperature.inCelsius, tz), "core_temp", round2);
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.key.localeCompare(b.key));
}

// ───────────────────────────── logged entries from Health Connect ─────────────────────────────

/** A record's stable id: Health Connect's own (it survives a re-read), else the kind and the record's time. */
const recordId = (r: { metadata?: { id?: string } }, kind: string, t: number) => `hc-${kind}-${r.metadata?.id ?? t}`;

/** Pulse's log vocabulary (src/queries/log.ts) for Health Connect's codes; unknown codes fall back as noted. */
const MEAL_NAME: Record<number, "BREAKFAST" | "LUNCH" | "DINNER" | "SNACK"> = {
  [MealType.BREAKFAST]: "BREAKFAST",
  [MealType.LUNCH]: "LUNCH",
  [MealType.DINNER]: "DINNER",
  [MealType.SNACK]: "SNACK",
};
const FLOW_NAME: Record<number, "LIGHT" | "MEDIUM" | "HEAVY"> = {
  [MenstruationFlow.LIGHT]: "LIGHT",
  [MenstruationFlow.MEDIUM]: "MEDIUM",
  [MenstruationFlow.HEAVY]: "HEAVY",
};
// POSITIVE is the LH peak; HIGH the rise in estrogen or LH before it (Health Connect's doc); the rest as named.
const OVULATION_NAME: Record<number, "POSITIVE" | "ESTROGEN_SURGE" | "NEGATIVE" | "INDETERMINATE"> = {
  [OvulationTestResult.POSITIVE]: "POSITIVE",
  [OvulationTestResult.HIGH]: "ESTROGEN_SURGE",
  [OvulationTestResult.NEGATIVE]: "NEGATIVE",
  [OvulationTestResult.INCONCLUSIVE]: "INDETERMINATE",
};

/** Longest a period record is walked day by day (a bad interval must not spin). */
export const MAX_PERIOD_DAYS = 60;

/**
 * Water, food and cycle records as rows of Pulse's log, `source: "health_connect"` (the Journal shows them as
 * "Logged in Fitbit", read-only). Shapes match the Journal's own LogData (src/queries/log.ts):
 *   Hydration → hydration-log { ml }, on the record's start time.
 *   Nutrition → nutrition-log { name, meal, kcal, protein, carbs, fat }: one row per record (Fitbit logs one per food);
 *               a nutrient the record lacks is null; a meal Health Connect doesn't know is "UNKNOWN".
 *   MenstruationPeriod → menstrual-period { start, end, flow }, one per record, flow the heaviest MenstruationFlow of
 *               its days; flow days no period record covers are grouped into periods by consecutive days.
 *   IntermenstrualBleeding → a one-day menstrual-period with flow SPOTTING and `spotting: true` ("Spotting").
 *   OvulationTest → ovulation-test { result }.
 * Ids are Health Connect's record ids, so a re-read replaces rather than duplicates.
 */
export function mapExternalEntries(input: HealthInput, tz: string): LoggedEntryRow[] {
  const out: LoggedEntryRow[] = [];
  const row = (id: string, type: string, t: number, data: unknown, day = localDay(t, tz)): LoggedEntryRow => ({
    id,
    type,
    ts: t,
    day,
    data,
    createdAt: t,
    source: "health_connect",
  });

  for (const r of input.Hydration ?? []) {
    const ml = Math.round(r.volume.inMilliliters);
    if (!(ml > 0)) continue;
    const t = ts(r.startTime);
    out.push(row(recordId(r, "water", t), "hydration-log", t, { ml }));
  }

  for (const r of input.Nutrition ?? []) {
    const t = ts(r.startTime);
    const grams = (m: { inGrams: number } | undefined) => (m && m.inGrams > 0 ? round1(m.inGrams) : null);
    const data = {
      name: r.name?.trim() || null,
      meal: MEAL_NAME[r.mealType] ?? "UNKNOWN",
      kcal: Math.max(0, Math.round(r.energy?.inKilocalories ?? 0)),
      protein: grams(r.protein),
      carbs: grams(r.totalCarbohydrate),
      fat: grams(r.totalFat),
    };
    if (!data.name && data.kcal === 0 && data.protein === null && data.carbs === null && data.fat === null) continue; // says nothing
    out.push(row(recordId(r, "food", t), "nutrition-log", t, data));
  }

  // Flow per day (heaviest wins), then the periods: the source's own records first, then runs of uncovered flow days.
  const flowDays = new Map<string, number>();
  for (const r of input.MenstruationFlow ?? []) {
    const day = localDay(ts(r.time), tz);
    flowDays.set(day, Math.max(flowDays.get(day) ?? 0, r.flow ?? 0));
  }
  const periods: { id: string; start: string; end: string }[] = [];
  for (const r of input.MenstruationPeriod ?? []) {
    const startIso = r.startTime ?? r.time;
    if (!startIso) continue;
    const a = ts(startIso);
    const b = Math.max(a, ts(r.endTime ?? startIso) - 1); // an interval ending at midnight ends the day before
    periods.push({ id: recordId(r, "period", a), start: localDay(a, tz), end: localDay(b, tz) });
  }
  const covered = (day: string) => periods.some((p) => p.start <= day && day <= p.end);
  let run: string[] = [];
  const flush = () => {
    if (run.length) periods.push({ id: `hc-period-${run[0]}`, start: run[0], end: run[run.length - 1] });
    run = [];
  };
  for (const day of [...flowDays.keys()].filter((d) => !covered(d)).sort()) {
    if (run.length && addDays(run[run.length - 1], 1) !== day) flush();
    run.push(day);
  }
  flush();
  for (const p of periods) {
    let heaviest = 0;
    for (let d = p.start, i = 0; d <= p.end && i < MAX_PERIOD_DAYS; d = addDays(d, 1), i++) heaviest = Math.max(heaviest, flowDays.get(d) ?? 0);
    out.push(row(p.id, "menstrual-period", localMidnight(p.start, tz), { start: p.start, end: p.end, flow: FLOW_NAME[heaviest] ?? null }, p.start));
  }

  for (const r of input.IntermenstrualBleeding ?? []) {
    const t = ts(r.time);
    const day = localDay(t, tz);
    out.push(row(recordId(r, "spotting", t), "menstrual-period", t, { start: day, end: day, flow: "SPOTTING", spotting: true }, day));
  }

  for (const r of input.OvulationTest ?? []) {
    const t = ts(r.time);
    out.push(row(recordId(r, "ovulation", t), "ovulation-test", t, { result: OVULATION_NAME[r.result] ?? "INDETERMINATE" }));
  }

  return out.sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
}

// ───────────────────────────── metrics ─────────────────────────────

export type MetricsInput = Pick<
  HealthInput,
  | "RestingHeartRate"
  | "HeartRateVariabilityRmssd"
  | "RespiratoryRate"
  | "OxygenSaturation"
  | "SkinTemperature"
  | "TotalCaloriesBurned"
  | "Vo2Max"
  | "Weight"
  | "BodyFat"
  | "LeanBodyMass"
>;

/**
 * One Metrics row per civil day that has anything. Nightly readings (HRV, respiration, SpO2) are taken inside the day's
 * main sleep through `NIGHT_GRACE_S` past its end; without one, HRV falls back to 00:00–12:00 local, then the first
 * reading within `HRV_AFTER_WAKE_S` after the wake, and the others to the whole day. Skin temperature pools the records overlapping the main sleep, else that morning window. `stepsByDay`
 * comes from `stepsPerDay`.
 */
export function mapMetrics(input: MetricsInput, sessions: Session[], stepsByDay: Map<string, number>, tz: string): Metrics[] {
  return finish(mapMetricsSteps(input, sessions, stepsByDay, tz));
}

/** mapMetrics, pausing as it goes. */
export function* mapMetricsSteps(input: MetricsInput, sessions: Session[], stepsByDay: Map<string, number>, tz: string): Steps<Metrics[]> {
  const rows = new Map<string, Metrics>();
  const row = (day: string) => {
    let m = rows.get(day);
    if (!m) rows.set(day, (m = emptyMetrics(day)));
    return m;
  };
  const mainSleep = new Map<string, Interval>();
  for (const s of sessions) if (s.isMain) mainSleep.set(s.day, { startTs: s.startTs, endTs: s.endTs });

  // Days with anything nightly: a main sleep, or any instantaneous reading.
  const days = new Set<string>(mainSleep.keys());
  const instant = <T extends { time: string }>(xs: T[] | undefined) =>
    (xs ?? []).map((r) => ({ r, t: ts(r.time), day: localDay(ts(r.time), tz) })).sort((a, b) => a.t - b.t);
  const hrv = instant(input.HeartRateVariabilityRmssd);
  const rhr = instant(input.RestingHeartRate);
  const resp = instant(input.RespiratoryRate);
  const spo2 = instant(input.OxygenSaturation);
  const vo2 = instant(input.Vo2Max);
  const weight = instant(input.Weight);
  const fat = instant(input.BodyFat);
  const lean = instant(input.LeanBodyMass);
  for (const xs of [hrv, rhr, resp, spo2, vo2, weight, fat, lean]) for (const x of xs) days.add(x.day);
  const skin = (input.SkinTemperature ?? []).map((r) => ({ r, w: interval(r) }));
  for (const { w } of skin) days.add(localDay(w.endTs, tz));

  for (const day of days) {
    yield;
    const night = mainSleep.get(day);
    const morning = morningWindow(day, tz);

    // Nightly readings: the main sleep's window (the wake instant included), else a fallback window.
    const nightly = <T>(xs: { t: number; day: string; r: T }[], fallback: "morning" | "day") => {
      const inNight = night ? xs.filter((x) => inNightWindow(x.t, night)) : [];
      if (inNight.length) return inNight.map((x) => x.r);
      return xs.filter((x) => (fallback === "morning" ? inside(x.t, morning) : x.day === day)).map((x) => x.r);
    };
    // HRV, last: the first reading in the hours after wake on the wake day (#123).
    let nightHrv = nightly(hrv, "morning");
    if (!nightHrv.length && night) nightHrv = hrv.filter((x) => x.day === day && x.t > night.endTs && x.t <= night.endTs + HRV_AFTER_WAKE_S).slice(0, 1).map((x) => x.r);
    const hrvMs = mean(nightHrv.map((r) => r.heartRateVariabilityMillis));
    const respBpm = mean(nightly(resp, "day").map((r) => r.rate));
    const spo2Pct = mean(nightly(spo2, "day").map((r) => r.percentage));
    const latestRhr = rhr.filter((x) => x.day === day).at(-1);
    const dayVo2 = vo2.filter((x) => x.day === day);
    const measuredVo2 = dayVo2.filter((x) => MEASURED_VO2_METHODS.has(x.r.measurementMethod)).at(-1);
    const estimatedVo2 = dayVo2.filter((x) => !MEASURED_VO2_METHODS.has(x.r.measurementMethod)).at(-1);
    // Weight and body fat: the latest reading of the local day, as the web maps Google's sample types.
    const latestWeight = weight.filter((x) => x.day === day).at(-1);
    const latestFat = fat.filter((x) => x.day === day).at(-1);
    // A scale that writes lean mass and weight but no body fat (#120): body fat is what the lean mass leaves of the latest
    // weight at or before it.
    const latestLean = latestFat ? undefined : lean.filter((x) => x.day === day).at(-1);
    const leanWeight = latestLean && weight.filter((x) => x.t <= latestLean.t).at(-1);
    const leanFatPct = latestLean && leanWeight ? 100 * (1 - latestLean.r.mass.inKilograms / leanWeight.r.weight.inKilograms) : null;

    // Skin temperature: records overlapping the main sleep (else the morning window), deltas pooled.
    const tempWindow = night ?? morning;
    const nightSkin = skin.filter(({ w }) => overlapSec(w, tempWindow) > 0 || (w.endTs === w.startTs && inside(w.startTs, tempWindow)));
    const deltas = nightSkin.flatMap(({ r }) => (r.deltas ?? []).map((d) => d.delta.inCelsius));
    const baseline = nightSkin.find(({ r }) => r.baseline)?.r.baseline?.inCelsius ?? null;
    const meanDelta = mean(deltas);
    let nightlyTempC: number | null = null;
    let tempBaselineC: number | null = null;
    if (meanDelta !== null || baseline !== null) {
      tempBaselineC = baseline ?? 0;
      nightlyTempC = tempBaselineC + (meanDelta ?? 0);
    }

    const has = hrvMs !== null || respBpm !== null || spo2Pct !== null || !!latestRhr || dayVo2.length > 0 || !!latestWeight || !!latestFat || !!latestLean || nightlyTempC !== null;
    if (!has) continue;
    const m = row(day);
    m.hrvMs = hrvMs === null ? null : round1(hrvMs);
    m.rhrBpm = latestRhr ? latestRhr.r.beatsPerMinute : null;
    m.respBpm = respBpm === null ? null : round1(respBpm);
    m.spo2Pct = spo2Pct === null ? null : round1(spo2Pct);
    m.vo2maxDaily = estimatedVo2 ? round1(estimatedVo2.r.vo2MillilitersPerMinuteKilogram) : null;
    m.vo2maxRun = measuredVo2 ? round1(measuredVo2.r.vo2MillilitersPerMinuteKilogram) : null;
    m.weightKg = latestWeight ? round1(latestWeight.r.weight.inKilograms) : null;
    m.bodyFatPct = latestFat ? round1(latestFat.r.percentage) : leanFatPct !== null && leanFatPct > 0 && leanFatPct < 100 ? round1(leanFatPct) : null;
    m.nightlyTempC = nightlyTempC === null ? null : round2(nightlyTempC);
    m.tempBaselineC = tempBaselineC === null ? null : round2(tempBaselineC);
    m.tempSdC = null;
  }

  for (const [day, kcal] of yield* sumPerDay(input.TotalCaloriesBurned ?? [], (r) => r.energy.inKilocalories, tz, true)) {
    row(day).calories = Math.round(kcal);
  }
  for (const [day, steps] of stepsByDay) {
    if (steps > 0) row(day).steps = Math.round(steps);
  }

  return [...rows.values()].sort((a, b) => a.day.localeCompare(b.day));
}

// ───────────────────────────── everything ─────────────────────────────

/** Maps one sync's records to Pulse rows. `tz` is the person's IANA zone; civil days are local to it. */
export function mapRecords(input: HealthInput, tz: string): MappedRecords {
  const { sessions, segments } = mapSleep(input.SleepSession ?? [], tz);
  const hr = mapHr(input.HeartRate ?? []);
  const hrv = mapHrv(input.HeartRateVariabilityRmssd ?? []);
  const steps = mapSteps(input.Steps ?? []);
  const stepsByDay = stepsPerDay(input.Steps ?? [], tz);
  const exercises = mapExercises(input.ExerciseSession ?? [], input.ActiveCaloriesBurned, input.Distance, tz, input.TotalCaloriesBurned);
  const dailyValues = mapDailyValues(input, tz);
  const metrics = mapMetrics(input, sessions, stepsByDay, tz);
  const externalEntries = mapExternalEntries(input, tz);
  const bloodPressure = mapBloodPressure(input.BloodPressure ?? [], tz);
  return { metrics, sessions, segments, exercises, hr, hrv, steps, dailyValues, externalEntries, bloodPressure };
}

// ───────────────────────────── blood pressure ─────────────────────────────

export type BloodPressureRejectionReason =
  | "invalid_timestamp"
  | "missing_values"
  | "non_finite"
  | "out_of_range"
  | "inverted_pressures";

export type BloodPressureDiagnostics = {
  total: number;
  accepted: number;
  rejected: number;
  rejectedReasons: Record<BloodPressureRejectionReason, number>;
};

export function createBloodPressureDiagnostics(): BloodPressureDiagnostics {
  return {
    total: 0,
    accepted: 0,
    rejected: 0,
    rejectedReasons: {
      invalid_timestamp: 0,
      missing_values: 0,
      non_finite: 0,
      out_of_range: 0,
      inverted_pressures: 0,
    },
  };
}

const BODY_POSITION_MAP: Record<number, string> = {
  [BloodPressureBodyPosition.UNKNOWN]: "unknown",
  [BloodPressureBodyPosition.STANDING_UP]: "standing_up",
  [BloodPressureBodyPosition.SITTING_DOWN]: "sitting_down",
  [BloodPressureBodyPosition.LYING_DOWN]: "lying_down",
  [BloodPressureBodyPosition.RECLINING]: "reclining",
};

const MEASUREMENT_LOCATION_MAP: Record<number, string> = {
  [BloodPressureMeasurementLocation.UNKNOWN]: "unknown",
  [BloodPressureMeasurementLocation.LEFT_WRIST]: "left_wrist",
  [BloodPressureMeasurementLocation.RIGHT_WRIST]: "right_wrist",
  [BloodPressureMeasurementLocation.LEFT_UPPER_ARM]: "left_upper_arm",
  [BloodPressureMeasurementLocation.RIGHT_UPPER_ARM]: "right_upper_arm",
};

function formatBodyPosition(pos: unknown): string | null {
  if (typeof pos === "number") return BODY_POSITION_MAP[pos] ?? String(pos);
  if (typeof pos === "string" && pos.trim().length > 0) return pos.trim();
  return null;
}

function formatMeasurementLocation(loc: unknown): string | null {
  if (typeof loc === "number") return MEASUREMENT_LOCATION_MAP[loc] ?? String(loc);
  if (typeof loc === "string" && loc.trim().length > 0) return loc.trim();
  return null;
}

function extractPressure(val: unknown): number {
  if (typeof val === "number") return val;
  if (typeof val === "object" && val !== null) {
    if ("inMillimetersOfMercury" in val && typeof (val as { inMillimetersOfMercury: unknown }).inMillimetersOfMercury === "number") {
      return (val as { inMillimetersOfMercury: number }).inMillimetersOfMercury;
    }
    if ("value" in val && typeof (val as { value: unknown }).value === "number") {
      return (val as { value: number }).value;
    }
  }
  return NaN;
}

export function mapBloodPressure(
  records: (BloodPressureRecord | BloodPressureInputRecord)[],
  tz: string,
  nowTs?: number,
  diagnostics?: BloodPressureDiagnostics,
): BloodPressureReading[] {
  const out: BloodPressureReading[] = [];
  const diag = diagnostics ?? createBloodPressureDiagnostics();

  for (const raw of records) {
    const r = raw as BloodPressureInputRecord & Partial<BloodPressureRecord>;
    diag.total++;
    const timeStr = r.time ?? r.startTime;
    if (!timeStr) {
      diag.rejected++;
      diag.rejectedReasons.invalid_timestamp++;
      continue;
    }
    const ms = Date.parse(timeStr);
    if (!Number.isFinite(ms)) {
      diag.rejected++;
      diag.rejectedReasons.invalid_timestamp++;
      continue;
    }
    const recordTs = Math.floor(ms / 1000);

    if (r.systolic === undefined || r.diastolic === undefined || r.systolic === null || r.diastolic === null) {
      diag.rejected++;
      diag.rejectedReasons.missing_values++;
      continue;
    }

    const systolic = extractPressure(r.systolic);
    const diastolic = extractPressure(r.diastolic);

    if (!Number.isFinite(systolic) || !Number.isFinite(diastolic)) {
      diag.rejected++;
      diag.rejectedReasons.non_finite++;
      continue;
    }

    // Plausibility envelope: 40-300 mmHg systolic, 20-200 mmHg diastolic.
    if (systolic < 40 || systolic > 300 || diastolic < 20 || diastolic > 200) {
      diag.rejected++;
      diag.rejectedReasons.out_of_range++;
      continue;
    }

    // Systolic must exceed diastolic (never swap!).
    if (systolic <= diastolic) {
      diag.rejected++;
      diag.rejectedReasons.inverted_pressures++;
      continue;
    }

    diag.accepted++;

    const day = localDay(recordTs, tz);
    const bodyPosition = formatBodyPosition(r.bodyPosition);
    const measurementLocation = formatMeasurementLocation(r.measurementLocation);

    const sourcePlatform = r.sourcePlatform ?? "health_connect";
    const sourceApplication = r.metadata?.dataOrigin ?? r.sourceApplication ?? null;
    const device = r.metadata?.device;
    const sourceDevice = device
      ? [device.manufacturer, device.model].filter(Boolean).join(" ") || null
      : (r.sourceDevice ?? null);

    const recMethodNum = r.metadata?.recordingMethod;
    let recordingMethod: string | null = null;
    if (recMethodNum === RECORDING_METHOD.RECORDING_METHOD_MANUAL_ENTRY) {
      recordingMethod = "manual";
    } else if (recMethodNum === RECORDING_METHOD.RECORDING_METHOD_ACTIVELY_RECORDED) {
      recordingMethod = "actively_recorded";
    } else if (recMethodNum === RECORDING_METHOD.RECORDING_METHOD_AUTOMATICALLY_RECORDED) {
      recordingMethod = "automatically_recorded";
    } else if (recMethodNum === RECORDING_METHOD.RECORDING_METHOD_UNKNOWN) {
      recordingMethod = "unknown";
    } else if (r.recordingMethod != null) {
      recordingMethod = String(r.recordingMethod);
    }

    let quality: BloodPressureQuality;
    if (r.quality) {
      quality = r.quality;
    } else if (recordingMethod === "manual" || recMethodNum === RECORDING_METHOD.RECORDING_METHOD_MANUAL_ENTRY) {
      quality = "manual";
    } else {
      const devType = device?.type as number | undefined;
      const isWearable =
        devType === DEVICE_TYPE.TYPE_WATCH ||
        devType === DEVICE_TYPE.TYPE_FITNESS_BAND ||
        devType === DEVICE_TYPE.TYPE_RING ||
        devType === DEVICE_TYPE.TYPE_CHEST_STRAP;

      if (isWearable) {
        quality = "derived";
      } else if (
        recMethodNum === RECORDING_METHOD.RECORDING_METHOD_ACTIVELY_RECORDED ||
        recordingMethod === "actively_recorded"
      ) {
        quality = "direct";
      } else {
        quality = "unknown";
      }
    }

    const id =
      r.metadata?.id ??
      r.metadata?.clientRecordId ??
      r.id ??
      `bp_${recordTs}_${systolic}_${diastolic}_${sourceApplication ?? ""}_${sourceDevice ?? ""}`;

    out.push({
      id,
      ts: recordTs,
      day,
      systolicMmhg: systolic,
      diastolicMmhg: diastolic,
      bodyPosition,
      measurementLocation,
      recordingMethod,
      sourcePlatform,
      sourceApplication,
      sourceDevice,
      quality,
      importedAt: nowTs ?? Math.floor(Date.now() / 1000),
    });
  }

  return out;
}
