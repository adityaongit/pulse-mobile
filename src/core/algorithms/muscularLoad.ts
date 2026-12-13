// Own algorithm (docs/algorithms/muscular-load.md): a strength set's load (kg moved × repetitions × effort), spread over
// the muscles it works, a session's load against the person's own recent sessions, each muscle's fatigue fading with
// time, the Epley one-repetition maximum and personal records. Strain is untouched: it stays heart-rate based.

export const MUSCLES = ["chest", "shoulders", "biceps", "triceps", "forearms", "lats", "upperBack", "lowerBack", "abs", "obliques", "glutes", "quads", "hamstrings", "calves", "adductors"] as const;
export type Muscle = (typeof MUSCLES)[number];
/** Large muscle groups clear fatigue more slowly. */
export const LARGE_MUSCLES: ReadonlySet<Muscle> = new Set(["chest", "lats", "upperBack", "lowerBack", "glutes", "quads", "hamstrings"]);

export const EQUIPMENT = ["barbell", "dumbbell", "kettlebell", "machine", "cable", "bodyweight"] as const;
export type Equipment = (typeof EQUIPMENT)[number];

/** An exercise as the load model needs it (the catalogue is src/lib/exercises.ts). */
export type Exercise = {
  key: string;
  equipment: Equipment;
  primary: readonly Muscle[];
  secondary: readonly Muscle[];
  /** Share of body weight one repetition moves (bodyweight exercises; added weight counts on top). */
  bodyweight?: number;
};

export const muscularConfig = {
  /** Share of a set's load a muscle takes: primary and secondary. */
  primary: 1,
  secondary: 0.5,
  /** Hours for fatigue to fall to 1/e: large and small muscle groups. */
  tauHours: { large: 72, small: 48 },
  /** Sessions before this many days count toward the person's usual session. */
  baselineDays: 28,
  /** RPE 8 (about two repetitions left) is effort 1; effort scales with RPE between these bounds. */
  rpeReference: 8,
  effortRange: [0.5, 1.25] as const,
};

export type LoadSet = { id: string; workoutId: string; exerciseId: string; ts: number; reps: number; weightKg: number | null; rpe: number | null };

/** Epley 1985: one-repetition maximum = weight × (1 + reps / 30); a single is the weight itself. Null without both. */
export function epley(weightKg: number | null, reps: number): number | null {
  if (weightKg == null || !(weightKg > 0) || !(reps >= 1)) return null;
  return reps === 1 ? weightKg : weightKg * (1 + reps / 30);
}

/** The effort multiplier of an RPE (1 to 10): RPE / 8 within 0.5 and 1.25; 1 without one. */
export function effortOf(rpe: number | null): number {
  if (rpe == null || !Number.isFinite(rpe)) return 1;
  const [lo, hi] = muscularConfig.effortRange;
  return Math.min(hi, Math.max(lo, rpe / muscularConfig.rpeReference));
}

/**
 * Kilograms one repetition moves: the weight, or for a bodyweight exercise its share of body weight plus any added
 * weight. Null when it isn't known (no weight on a loaded exercise, no body weight for a bodyweight one).
 */
export function movedKg(ex: Exercise | undefined, weightKg: number | null, bodyKg: number | null): number | null {
  if (!ex) return weightKg != null && weightKg > 0 ? weightKg : null;
  if (ex.bodyweight != null) return bodyKg != null && bodyKg > 0 ? bodyKg * ex.bodyweight + (weightKg ?? 0) : null;
  return weightKg != null && weightKg > 0 ? weightKg : null;
}

/** A set's load: kg moved × reps × effort; null when the weight moved isn't known. */
export function setLoad(s: LoadSet, ex: Exercise | undefined, bodyKg: number | null): number | null {
  const kg = movedKg(ex, s.weightKg, bodyKg);
  return kg == null || !(s.reps > 0) ? null : kg * s.reps * effortOf(s.rpe);
}

export type MuscleLoads = Record<Muscle, number>;
export const zeroLoads = (): MuscleLoads => Object.fromEntries(MUSCLES.map((m) => [m, 0])) as MuscleLoads;

/** A load spread over an exercise's muscles: all of it to each primary muscle, half to each secondary. */
export function spread(load: number, ex: Exercise | undefined, into: MuscleLoads = zeroLoads()): MuscleLoads {
  if (!ex) return into;
  for (const m of ex.primary) into[m] += load * muscularConfig.primary;
  for (const m of ex.secondary) into[m] += load * muscularConfig.secondary;
  return into;
}

export const tauOf = (m: Muscle) => (LARGE_MUSCLES.has(m) ? muscularConfig.tauHours.large : muscularConfig.tauHours.small);

export type LoadedSet = LoadSet & { load: number | null };

/**
 * Each muscle's fatigue at `now` (Unix seconds): every earlier set's load on it, fading exponentially with the muscle's
 * time constant.
 */
export function fatigueAt(sets: readonly LoadedSet[], exOf: (id: string) => Exercise | undefined, now: number): MuscleLoads {
  const out = zeroLoads();
  for (const s of sets) {
    if (s.load == null || s.ts > now) continue;
    const per = spread(s.load, exOf(s.exerciseId));
    const hours = (now - s.ts) / 3600;
    for (const m of MUSCLES) if (per[m] > 0) out[m] += per[m] * Math.exp(-hours / tauOf(m));
  }
  return out;
}

/**
 * Freshness per muscle, 0 to 1: one minus fatigue over the person's usual session load on that muscle (`usual`); null
 * for a muscle without a usual session.
 */
export function freshness(fatigue: MuscleLoads, usual: Partial<MuscleLoads>): Record<Muscle, number | null> {
  return Object.fromEntries(MUSCLES.map((m) => [m, usual[m] && usual[m]! > 0 ? Math.min(1, Math.max(0, 1 - fatigue[m] / usual[m]!)) : null])) as Record<Muscle, number | null>;
}

export type Session = { workoutId: string; ts: number; load: number; muscles: MuscleLoads; sets: number };

/** Sets grouped by workout: each session's start (its first set), load and muscle loads. Oldest first. */
export function sessionsOf(sets: readonly LoadedSet[], exOf: (id: string) => Exercise | undefined): Session[] {
  const by = new Map<string, Session>();
  for (const s of sets) {
    const x = by.get(s.workoutId) ?? { workoutId: s.workoutId, ts: s.ts, load: 0, muscles: zeroLoads(), sets: 0 };
    x.ts = Math.min(x.ts, s.ts);
    x.sets += 1;
    if (s.load != null) {
      x.load += s.load;
      spread(s.load, exOf(s.exerciseId), x.muscles);
    }
    by.set(s.workoutId, x);
  }
  return [...by.values()].sort((a, b) => a.ts - b.ts || (a.workoutId < b.workoutId ? -1 : 1));
}

/** The usual session: mean load (and per muscle, over the sessions that worked it) of sessions in the 28 days before `ts`. */
export function usualSession(sessions: readonly Session[], ts: number): { load: number | null; muscles: Partial<MuscleLoads>; n: number } {
  const from = ts - muscularConfig.baselineDays * 86_400;
  const before = sessions.filter((s) => s.ts >= from && s.ts < ts && s.load > 0);
  const muscles: Partial<MuscleLoads> = {};
  for (const m of MUSCLES) {
    const xs = before.map((s) => s.muscles[m]).filter((v) => v > 0);
    if (xs.length) muscles[m] = xs.reduce((a, b) => a + b, 0) / xs.length;
  }
  return { load: before.length ? before.reduce((a, s) => a + s.load, 0) / before.length : null, muscles, n: before.length };
}

export type Record1Rm = { setId: string; exerciseId: string; ts: number; e1rm: number; previous: number };

/**
 * Sets that beat every earlier set of their exercise on estimated one-repetition maximum (a first set is no record). Sets
 * at the same time (logged after the workout, all at its start) keep the order given, the store's set order: their ids
 * are random and new on every save.
 */
export function personalRecords(sets: readonly LoadSet[], exOf: (id: string) => Exercise | undefined, bodyKgAt: (ts: number) => number | null): Record1Rm[] {
  const best = new Map<string, number>();
  const out: Record1Rm[] = [];
  for (const s of [...sets].sort((a, b) => a.ts - b.ts)) {
    const e = epley(movedKg(exOf(s.exerciseId), s.weightKg, bodyKgAt(s.ts)), s.reps);
    if (e == null) continue;
    const prev = best.get(s.exerciseId);
    if (prev != null && e > prev + 1e-9) out.push({ setId: s.id, exerciseId: s.exerciseId, ts: s.ts, e1rm: e, previous: prev });
    if (prev == null || e > prev) best.set(s.exerciseId, e);
  }
  return out;
}
