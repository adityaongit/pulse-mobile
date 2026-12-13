import { SqliteWorkoutStore } from "./workoutDb";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import type { RecordedWorkout, WorkoutSample } from "@/live/workout";

const sql = vi.hoisted(() => ({ current: null as DatabaseSync | null, preset: null as DatabaseSync | null }));
vi.mock("expo-sqlite", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  return { openDatabaseAsync: async () => {
    const db = sql.preset ?? new DatabaseSync(":memory:");
    sql.preset = null;
    sql.current = db;
    const adapter = {
      execAsync: async (query: string) => { db.exec(query); },
      getFirstAsync: async (query: string, ...params: SQLInputValue[]) => db.prepare(query).get(...params) ?? null,
      getAllAsync: async (query: string, ...params: SQLInputValue[]) => db.prepare(query).all(...params),
      runAsync: async (query: string, ...params: SQLInputValue[]) => db.prepare(query).run(...params),
      closeAsync: async () => { db.close(); },
      withExclusiveTransactionAsync: async (run: (tx: unknown) => Promise<void>) => {
        db.exec("BEGIN IMMEDIATE");
        try { await run(adapter); db.exec("COMMIT"); } catch (error) { db.exec("ROLLBACK"); throw error; }
      },
    };
    return adapter;
  } };
});

const session = { id: "local-1", startedAt: 100, status: "recording", revision: 1, seq: 1 } as RecordedWorkout;
const sample: WorkoutSample = { seq: 1, t: 100, elapsedMs: 0, epoch: 1, bpm: 140, rrMs: [] };
afterEach(() => { sql.current?.close(); sql.current = null; });
describe("workout SQLite transactions", () => {
  it("rolls back the session, samples and journal cursor together on a failed sample write", async () => {
    const store = new SqliteWorkoutStore();
    await store.ingest(session, [sample], 50);
    sql.current!.exec("CREATE TRIGGER reject_sample BEFORE INSERT ON workout_samples WHEN NEW.seq=2 BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    await expect(store.ingest({ ...session, revision: 2, seq: 2 }, [{ ...sample, seq: 2 }], 100)).rejects.toThrow("disk full");
    expect(await store.cursor(session.id)).toBe(50);
    expect((await store.get(session.id))?.revision).toBe(1);
    expect(await store.samples(session.id)).toHaveLength(1);
    sql.current!.exec("DROP TRIGGER reject_sample");
    await store.ingest({ ...session, revision: 2, seq: 2 }, [{ ...sample, seq: 2 }], 100);
    expect(await store.cursor(session.id)).toBe(100);
    expect(await store.samples(session.id)).toHaveLength(2);
  });
  it("deduplicates replay and never regresses completed metadata or its cursor", async () => {
    const store = new SqliteWorkoutStore();
    await store.ingest({ ...session, status: "completed", revision: 2 }, [sample], 100);
    await store.ingest(session, [sample], 50);
    expect((await store.get(session.id))?.status).toBe("completed");
    expect(await store.cursor(session.id)).toBe(100);
    expect(await store.samples(session.id)).toHaveLength(1);
  });
});

describe("workout SQLite strength sets", () => {
  it("upgrades a version 1 database and keeps sets with their workout", async () => {
    const store = new SqliteWorkoutStore();
    await store.ingest(session, [sample], 50);
    const set = { id: "s1", workoutId: session.id, exerciseId: "squat", setIndex: 0, reps: 5, weightKg: 100, rpe: null, ts: 120 };
    await store.putSets(session.id, [{ ...set, id: "s2", setIndex: 1, ts: 130, weightKg: null, rpe: 9 }, set]);
    expect(sql.current!.prepare("PRAGMA user_version").get()).toEqual({ user_version: 2 });
    expect((await store.sets(session.id)).map((x) => [x.id, x.weightKg, x.rpe])).toEqual([["s1", 100, null], ["s2", null, 9]]);
    expect((await store.setsSince(125)).map((x) => x.id)).toEqual(["s2"]);
    await store.putSets(session.id, [set]);
    expect(await store.sets(session.id)).toEqual([set]);
    await store.remove(session.id);
    expect(await store.setsSince(0)).toEqual([]);
  });
  it("adds the sets table to a database written by version 1", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const v1 = new DatabaseSync(":memory:");
    v1.exec("CREATE TABLE workout_sessions (id TEXT PRIMARY KEY, started_at INTEGER NOT NULL, body TEXT NOT NULL, cursor INTEGER NOT NULL); CREATE TABLE workout_samples (session_id TEXT NOT NULL, seq INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(session_id,seq)); PRAGMA user_version=1;");
    sql.preset = v1;
    const store = new SqliteWorkoutStore();
    expect(await store.sets("none")).toEqual([]);
    expect(sql.current!.prepare("PRAGMA user_version").get()).toEqual({ user_version: 2 });
  });
});
