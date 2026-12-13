// Strength Trainer (Pulse-only): the sets logged for a workout with their load, estimated one-repetition maximum and
// records; the activity's muscular section; and the Strength page (muscle freshness, sessions, exercise history).
// Sets live in the workouts database (store.workouts), so a Health Connect re-import leaves them.
// docs/algorithms/muscular-load.md.
import { epley, fatigueAt, freshness, movedKg, MUSCLES, personalRecords, sessionsOf, setLoad, usualSession, type LoadedSet, type Muscle, type Record1Rm } from "@/core/algorithms/muscularLoad";
import type { StrengthSet } from "@/data/types";
import { exerciseName, exerciseOf } from "@/lib/exercises";
import { localDay } from "@/lib/time";
import type { QueryCtx } from "./ctx";

export type SetRow = StrengthSet & { load: number | null; e1rm: number | null; pr: boolean };
export type ExerciseBlock = { exerciseId: string; name: string; sets: SetRow[]; bestE1rm: number | null; pr: boolean };
export type MuscleLoad = { muscle: Muscle; load: number };

export type WorkoutStrengthVM = {
  workoutId: string;
  sets: StrengthSet[];
  blocks: ExerciseBlock[];
  /** Sum of the sets whose load is known; null when none is. */
  load: number | null;
  /** The mean session in the 28 days before. */
  usual: number | null;
  usualSessions: number;
  muscles: MuscleLoad[];
  /** Sets with no known load (no weight, or no body weight for a bodyweight exercise). */
  unknownLoad: number;
  bodyKg: number | null;
};

/** Body weight on or before a moment: the latest weight reading's day at or before its local day; one look per day. */
async function bodyWeights(ctx: QueryCtx): Promise<(ts: number) => number | null> {
  const rows = (await ctx.store.allMetrics()).filter((m) => m.weightKg != null && m.weightKg > 0).sort((a, b) => (a.day < b.day ? -1 : 1));
  const byDay = new Map<string, number | null>();
  return (ts) => {
    const day = localDay(ts, ctx.timeZone);
    if (!byDay.has(day)) {
      let kg: number | null = null;
      for (const r of rows) {
        if (r.day > day) break;
        kg = r.weightKg;
      }
      byDay.set(day, kg);
    }
    return byDay.get(day) ?? null;
  };
}

/**
 * Every set whose workout is still there, oldest first: one imported from Health Connect or recorded in Pulse (and
 * `keep`'s, the one on screen). A workout deleted in Health Connect leaves its sets in the workouts database; they count
 * toward no load, record or usual session, and link to no page.
 */
async function liveSets(ctx: QueryCtx, keep?: string): Promise<{ sets: StrengthSet[]; imported: Set<string> }> {
  const [sets, exercises, recorded] = await Promise.all([ctx.store.workouts.setsSince(0), ctx.store.allExercises(), ctx.store.workouts.list(Number.MAX_SAFE_INTEGER)]);
  const imported = new Set(exercises.map((e) => e.id));
  const recordedIds = new Set(recorded.map((w) => w.id));
  return { sets: sets.filter((s) => s.workoutId === keep || imported.has(s.workoutId) || recordedIds.has(s.workoutId)), imported };
}

type Loaded = StrengthSet & LoadedSet;
const loadedOf = (sets: StrengthSet[], bodyAt: (ts: number) => number | null): Loaded[] => sets.map((s) => ({ ...s, load: setLoad(s, exerciseOf(s.exerciseId), bodyAt(s.ts)) }));

/** The sets of one workout as blocks per exercise (in the order first logged), with load, e1RM and records; null with none. */
export async function getWorkoutStrength(ctx: QueryCtx, workoutId: string): Promise<WorkoutStrengthVM | null> {
  const sets = await ctx.store.workouts.sets(workoutId);
  if (!sets.length) return null;
  const [{ sets: all }, bodyAt] = await Promise.all([liveSets(ctx, workoutId), bodyWeights(ctx)]);
  const loaded = loadedOf(all, bodyAt);
  const prs = new Set(personalRecords(all, exerciseOf, bodyAt).map((p) => p.setId));
  const mine = loaded.filter((s) => s.workoutId === workoutId).sort((a, b) => a.setIndex - b.setIndex);
  const blocks: ExerciseBlock[] = [];
  for (const s of mine) {
    let b = blocks.find((x) => x.exerciseId === s.exerciseId);
    if (!b) blocks.push((b = { exerciseId: s.exerciseId, name: exerciseName(s.exerciseId), sets: [], bestE1rm: null, pr: false }));
    const e1rm = epley(movedKg(exerciseOf(s.exerciseId), s.weightKg, bodyAt(s.ts)), s.reps);
    const pr = prs.has(s.id);
    b.sets.push({ ...s, e1rm, pr });
    if (e1rm != null && (b.bestE1rm == null || e1rm > b.bestE1rm)) b.bestE1rm = e1rm;
    b.pr ||= pr;
  }
  const sessions = sessionsOf(loaded, exerciseOf);
  const session = sessions.find((x) => x.workoutId === workoutId)!;
  const usual = usualSession(sessions, session.ts);
  const known = mine.filter((s) => s.load != null);
  return {
    workoutId,
    sets,
    blocks,
    load: known.length ? session.load : null,
    usual: usual.load,
    usualSessions: usual.n,
    muscles: MUSCLES.filter((m) => session.muscles[m] > 0)
      .map((m) => ({ muscle: m, load: session.muscles[m] }))
      .sort((a, b) => b.load - a.load),
    unknownLoad: mine.length - known.length,
    bodyKg: bodyAt(session.ts),
  };
}

export type StrengthVM = {
  /** Each muscle's freshness now (0 to 1; null with no usual session for it) and its fatigue. */
  muscles: { muscle: Muscle; freshness: number | null; fatigue: number }[];
  sessions: { workoutId: string; day: string; ts: number; load: number; sets: number; href: string }[];
  exercises: { exerciseId: string; name: string; lastDay: string; sessions: number; best: { e1rm: number; day: string } | null; points: { day: string; e1rm: number }[] }[];
  records: (Record1Rm & { name: string; day: string })[];
  last28: { load: number; sessions: number };
  any: boolean;
};

export async function getStrength(ctx: QueryCtx): Promise<StrengthVM> {
  const [{ sets: all, imported: importedIds }, bodyAt] = await Promise.all([liveSets(ctx), bodyWeights(ctx)]);
  const empty: StrengthVM = { muscles: MUSCLES.map((m) => ({ muscle: m, freshness: null, fatigue: 0 })), sessions: [], exercises: [], records: [], last28: { load: 0, sessions: 0 }, any: false };
  if (!all.length) return empty;
  const loaded = loadedOf(all, bodyAt);
  const sessions = sessionsOf(loaded, exerciseOf);
  const now = ctx.now;
  const fatigue = fatigueAt(loaded, exerciseOf, now);
  const fresh = freshness(fatigue, usualSession(sessions, now).muscles);
  const day = (ts: number) => localDay(ts, ctx.timeZone);

  const byExercise = new Map<string, StrengthVM["exercises"][number]>();
  const bestOf = new Map<string, number>();
  for (const s of loaded) {
    const e1rm = epley(movedKg(exerciseOf(s.exerciseId), s.weightKg, bodyAt(s.ts)), s.reps);
    const x = byExercise.get(s.exerciseId) ?? { exerciseId: s.exerciseId, name: exerciseName(s.exerciseId), lastDay: day(s.ts), sessions: 0, best: null, points: [] };
    const d = day(s.ts);
    if (d > x.lastDay) x.lastDay = d;
    const key = `${s.exerciseId}|${s.workoutId}`;
    if (!bestOf.has(key)) x.sessions += 1;
    if (e1rm != null) {
      if ((bestOf.get(key) ?? -1) < e1rm) {
        bestOf.set(key, e1rm);
        const p = x.points.find((pt) => pt.day === d);
        if (p) p.e1rm = Math.max(p.e1rm, e1rm);
        else x.points.push({ day: d, e1rm });
      }
      if (!x.best || e1rm > x.best.e1rm) x.best = { e1rm, day: d };
    } else if (!bestOf.has(key)) bestOf.set(key, -1);
    byExercise.set(s.exerciseId, x);
  }
  const from28 = now - 28 * 86_400;
  const recent = sessions.filter((s) => s.ts >= from28);
  return {
    muscles: MUSCLES.map((m) => ({ muscle: m, freshness: fresh[m], fatigue: fatigue[m] })),
    sessions: [...sessions]
      .reverse()
      .slice(0, 10)
      .map((s) => ({ workoutId: s.workoutId, day: day(s.ts), ts: s.ts, load: s.load, sets: s.sets, href: importedIds.has(s.workoutId) ? `/activity/${s.workoutId}` : `/workout/${s.workoutId}` })),
    exercises: [...byExercise.values()].map((x) => ({ ...x, points: x.points.sort((a, b) => (a.day < b.day ? -1 : 1)) })).sort((a, b) => (a.lastDay > b.lastDay ? -1 : a.lastDay < b.lastDay ? 1 : a.name.localeCompare(b.name))),
    records: personalRecords(all, exerciseOf, bodyAt)
      .reverse()
      .slice(0, 10)
      .map((r) => ({ ...r, name: exerciseName(r.exerciseId), day: day(r.ts) })),
    last28: { load: recent.reduce((a, s) => a + s.load, 0), sessions: recent.length },
    any: true,
  };
}

/** The exercises logged most in the last 60 days, most used first (the set logger's quick picks). */
export async function recentExercises(ctx: QueryCtx, limit = 8): Promise<string[]> {
  const sets = await ctx.store.workouts.setsSince(ctx.now - 60 * 86_400);
  const n = new Map<string, number>();
  for (const s of sets) n.set(s.exerciseId, (n.get(s.exerciseId) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, limit).map(([id]) => id);
}

/**
 * Where an activity's sets are kept: under its own id, or, for an imported copy of a workout recorded in Pulse (the
 * session Pulse wrote to Health Connect), under the recorded workout's id.
 */
export async function resolveStrengthId(ctx: QueryCtx, activityId: string): Promise<string> {
  if ((await ctx.store.workouts.sets(activityId)).length) return activityId;
  const recorded = (await ctx.store.workouts.list(500)).find((w) => w.hcId === activityId);
  return recorded?.id ?? activityId;
}

export type SetLoggerVM = { sets: StrengthSet[]; recent: string[]; bodyKg: number | null; nowS: number };

/** What the set logger opens with: the workout's stored sets (in order), quick picks and the latest body weight. */
export async function getSetLogger(ctx: QueryCtx, workoutId: string): Promise<SetLoggerVM> {
  const [sets, recent, bodyAt] = await Promise.all([ctx.store.workouts.sets(workoutId), recentExercises(ctx), bodyWeights(ctx)]);
  return { sets: [...sets].sort((a, b) => a.setIndex - b.setIndex), recent, bodyKg: bodyAt(ctx.now), nowS: ctx.now };
}
