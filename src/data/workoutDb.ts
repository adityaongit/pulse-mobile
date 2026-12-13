import { openDatabaseAsync, type SQLiteDatabase } from "expo-sqlite";
import type { StrengthSet } from "./types";
import { keepHcId, type WorkoutStore } from "./workouts";
import type { RecordedWorkout, WorkoutSample } from "@/live/workout";

/** The schema version this build writes: 1 sessions and samples, 2 strength sets. */
const SCHEMA_VERSION = 2;

type SetRow = { id: string; workout_id: string; exercise_id: string; set_index: number; reps: number; weight_kg: number | null; rpe: number | null; ts: number };
const setOf = (r: SetRow): StrengthSet => ({
  id: r.id, workoutId: r.workout_id, exerciseId: r.exercise_id, setIndex: r.set_index, reps: r.reps, weightKg: r.weight_kg, rpe: r.rpe, ts: r.ts,
});

export class SqliteWorkoutStore implements WorkoutStore {
  private opening: Promise<SQLiteDatabase> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private db() {
    return this.opening ??= openDatabaseAsync("pulse-workouts.db", { useNewConnection: true }).then(async (db) => {
      try {
      await db.execAsync("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
      const version = (await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version"))?.user_version ?? 0;
      if (version > SCHEMA_VERSION) throw new Error("unsupportedWorkoutSchema");
      if (version === 0) await db.withExclusiveTransactionAsync(async (tx) => tx.execAsync(`
        CREATE TABLE IF NOT EXISTS workout_sessions (id TEXT PRIMARY KEY, started_at INTEGER NOT NULL, body TEXT NOT NULL, cursor INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS workout_sessions_recent ON workout_sessions(started_at DESC);
        CREATE TABLE IF NOT EXISTS workout_samples (session_id TEXT NOT NULL, seq INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(session_id,seq));
        PRAGMA user_version=1;`));
      // Version 2: strength sets (Strength Trainer), keyed to a recorded or an imported workout.
      if (version < 2) await db.withExclusiveTransactionAsync(async (tx) => tx.execAsync(`
        CREATE TABLE IF NOT EXISTS strength_sets (id TEXT PRIMARY KEY, workout_id TEXT NOT NULL, exercise_id TEXT NOT NULL, set_index INTEGER NOT NULL, reps INTEGER NOT NULL, weight_kg REAL, rpe REAL, ts INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS strength_sets_workout ON strength_sets(workout_id, set_index);
        CREATE INDEX IF NOT EXISTS strength_sets_ts ON strength_sets(ts);
        PRAGMA user_version=2;`));
      return db;
      } catch (error) { await db.closeAsync().catch(() => {}); throw error; }
    }).catch((error) => { this.opening = null; throw error; });
  }
  private write<T>(run: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
    const task = this.queue.then(async () => run(await this.db()));
    this.queue = task.catch(() => {});
    return task;
  }
  async get(id: string) {
    const row = await (await this.db()).getFirstAsync<{ body: string }>("SELECT body FROM workout_sessions WHERE id=?", id);
    return row ? JSON.parse(row.body) as RecordedWorkout : null;
  }
  async list(limit = 25, before = Number.MAX_SAFE_INTEGER) {
    const rows = await (await this.db()).getAllAsync<{ body: string }>("SELECT body FROM workout_sessions WHERE started_at<? ORDER BY started_at DESC LIMIT ?", before, limit);
    return rows.map((r) => JSON.parse(r.body) as RecordedWorkout);
  }
  async samples(id: string) {
    const rows = await (await this.db()).getAllAsync<{ body: string }>("SELECT body FROM workout_samples WHERE session_id=? ORDER BY seq", id);
    return rows.map((r) => JSON.parse(r.body) as WorkoutSample);
  }
  async cursor(id: string) {
    return (await (await this.db()).getFirstAsync<{ cursor: number }>("SELECT cursor FROM workout_sessions WHERE id=?", id))?.cursor ?? 0;
  }
  ingest(session: RecordedWorkout, samples: readonly WorkoutSample[], cursor: number): Promise<void> {
    return this.write((db) => db.withExclusiveTransactionAsync(async (tx) => {
      const previous = await tx.getFirstAsync<{ body: string; cursor: number }>("SELECT body,cursor FROM workout_sessions WHERE id=?", session.id);
      const old = previous ? JSON.parse(previous.body) as RecordedWorkout : null;
      const newest = old && (old.revision > session.revision || old.seq > session.seq || (old.status === "completed" && session.status !== "completed")) ? old : keepHcId(old, session);
      await tx.runAsync("INSERT INTO workout_sessions(id,started_at,body,cursor) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body,cursor=excluded.cursor", session.id, session.startedAt, JSON.stringify(newest), Math.max(previous?.cursor ?? 0, cursor));
      for (const s of samples) await tx.runAsync("INSERT OR IGNORE INTO workout_samples(session_id,seq,body) VALUES(?,?,?)", session.id, s.seq, JSON.stringify(s));
    }));
  }
  remove(id: string): Promise<void> {
    return this.write((db) => db.withExclusiveTransactionAsync(async (tx) => {
      await tx.runAsync("DELETE FROM workout_samples WHERE session_id=?", id);
      await tx.runAsync("DELETE FROM strength_sets WHERE workout_id=?", id);
      await tx.runAsync("DELETE FROM workout_sessions WHERE id=?", id);
    }));
  }
  clear(): Promise<void> {
    return this.write((db) => db.withExclusiveTransactionAsync(async (tx) => {
      await tx.execAsync("DELETE FROM workout_samples; DELETE FROM strength_sets; DELETE FROM workout_sessions;");
    }));
  }
  putSets(workoutId: string, sets: readonly StrengthSet[]): Promise<void> {
    return this.write((db) => db.withExclusiveTransactionAsync(async (tx) => {
      await tx.runAsync("DELETE FROM strength_sets WHERE workout_id=?", workoutId);
      for (const x of sets) {
        await tx.runAsync(
          "INSERT OR REPLACE INTO strength_sets(id,workout_id,exercise_id,set_index,reps,weight_kg,rpe,ts) VALUES(?,?,?,?,?,?,?,?)",
          x.id, workoutId, x.exerciseId, x.setIndex, x.reps, x.weightKg, x.rpe, x.ts,
        );
      }
    }));
  }
  async sets(workoutId: string) {
    const rows = await (await this.db()).getAllAsync<SetRow>("SELECT * FROM strength_sets WHERE workout_id=? ORDER BY set_index, id", workoutId);
    return rows.map(setOf);
  }
  async setsSince(fromTs: number) {
    const rows = await (await this.db()).getAllAsync<SetRow>("SELECT * FROM strength_sets WHERE ts>=? ORDER BY ts, set_index, id", fromTs);
    return rows.map(setOf);
  }
}
