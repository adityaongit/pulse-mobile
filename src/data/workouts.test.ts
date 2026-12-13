import { describe, expect, it } from "vitest";
import { MemoryStore } from "./memory";
import type { StrengthSet } from "./types";
import type { RecordedWorkout, WorkoutSample } from "@/live/workout";

const session = { schemaVersion: 1, id: "local-1", type: "walk", status: "completed", startedAt: 100, endedAt: 200, activeMs: 100, revision: 1 } as RecordedWorkout;
const sample = { seq: 1, t: 100, elapsedMs: 0, epoch: 1, bpm: 100, rrMs: [] } satisfies WorkoutSample;
describe("personal workout ownership", () => {
  it("retains recordings during imported-data clearing and source/demo reset", async () => {
    const store = new MemoryStore();
    await store.workouts.ingest(session, [sample], 50);
    await store.clearImported({ from: "2026-10-01", to: "2026-10-29" }, 0, 9_999_999);
    await store.clearAll();
    expect(await store.workouts.get(session.id)).toEqual(session);
    expect(await store.workouts.samples(session.id)).toEqual([sample]);
  });
  it("replays journal chunks idempotently and keeps cursor with session data", async () => {
    const store = new MemoryStore().workouts;
    await store.ingest(session, [sample], 50);
    await store.ingest(session, [sample], 50);
    expect(await store.samples(session.id)).toHaveLength(1);
    expect(await store.cursor(session.id)).toBe(50);
    await store.clear();
    expect(await store.list()).toEqual([]);
  });
  it("keeps more than fifty sessions and pages history", async () => {
    const store = new MemoryStore().workouts;
    for (let i = 1; i <= 75; i++) await store.ingest({ ...session, id: `s-${i}`, startedAt: i }, [], 0);
    expect(await store.list(100)).toHaveLength(75);
    const first = await store.list(25);
    const second = await store.list(25, first.at(-1)!.startedAt);
    expect(first[0].startedAt).toBe(75);
    expect(second[0].startedAt).toBe(50);
  });
});

const set = (id: string, workoutId: string, setIndex: number, ts: number, o: Partial<StrengthSet> = {}): StrengthSet => ({
  id, workoutId, exerciseId: "bench_press", setIndex, reps: 8, weightKg: 60, rpe: 8, ts, ...o,
});
describe("strength sets", () => {
  it("replaces a workout's sets, lists them in order and since a time, and goes with the workout", async () => {
    const store = new MemoryStore().workouts;
    await store.putSets("w1", [set("b", "w1", 1, 300), set("a", "w1", 0, 200)]);
    await store.putSets("w2", [set("c", "w2", 0, 250, { exerciseId: "squat", weightKg: null, rpe: null })]);
    expect((await store.sets("w1")).map((x) => x.id)).toEqual(["a", "b"]);
    expect((await store.setsSince(250)).map((x) => x.id)).toEqual(["c", "b"]);
    // Saving the workout's sets again replaces them all.
    await store.putSets("w1", [set("d", "w1", 0, 400, { reps: 5, weightKg: 80 })]);
    expect(await store.sets("w1")).toEqual([set("d", "w1", 0, 400, { reps: 5, weightKg: 80 })]);
    await store.putSets("w1", []);
    expect(await store.sets("w1")).toEqual([]);
    await store.remove("w2");
    expect(await store.setsSince(0)).toEqual([]);
  });
  it("survives a clear of the imported data", async () => {
    const store = new MemoryStore();
    await store.workouts.putSets("hc-ex-1", [set("a", "hc-ex-1", 0, 200)]);
    await store.clearImported({ from: "2026-10-01", to: "2026-10-29" }, 0, 9_999_999);
    await store.clearAll();
    expect(await store.workouts.sets("hc-ex-1")).toHaveLength(1);
  });
});
