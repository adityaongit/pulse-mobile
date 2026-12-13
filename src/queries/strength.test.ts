import { beforeEach, describe, expect, it } from "vitest";
import { openMemoryStore } from "@/data/memory";
import type { Store } from "@/data/store";
import { emptyMetrics, type Profile, type StrengthSet } from "@/data/types";
import type { RecordedWorkout } from "@/live/workout";
import { localMidnight } from "@/lib/time";
import type { QueryCtx } from "./ctx";
import { getSetLogger, getStrength, getWorkoutStrength, resolveStrengthId } from "./strength";

const TZ = "Europe/Paris";
const T = localMidnight("2026-11-02", TZ) + 18 * 3600;
const H = 3600;
let store: Store;
const profile: Profile = { birthDate: "1990-01-01", sex: "male", maxHr: null, heightCm: 180, timeZone: TZ };
const q = (now = T + 96 * H + H): QueryCtx => ({ store, profile, timeZone: TZ, today: "2026-11-06", now, sync: { lastSyncTs: null, firstDay: null, lastError: null } });
const set = (id: string, workoutId: string, exerciseId: string, setIndex: number, ts: number, reps: number, weightKg: number | null, rpe: number | null = null): StrengthSet => ({ id, workoutId, exerciseId, setIndex, reps, weightKg, rpe, ts });

beforeEach(async () => {
  store = openMemoryStore();
  await store.upsertMetrics([{ ...emptyMetrics("2026-10-30"), weightKg: 80 }]);
  await store.workouts.putSets("w1", [set("a", "w1", "bench_press", 0, T, 5, 100), set("b", "w1", "bench_press", 1, T + 120, 5, 100)]);
  await store.workouts.putSets("w2", [set("c", "w2", "back_squat", 0, T + 48 * H, 5, 140), set("d", "w2", "pull_up", 1, T + 48 * H + 300, 8, null)]);
  await store.workouts.putSets("w3", [set("e", "w3", "bench_press", 0, T + 96 * H, 5, 105, 10)]);
});

describe("getWorkoutStrength", () => {
  it("scores a session's sets against the usual session before it and marks records", async () => {
    const vm = (await getWorkoutStrength(q(), "w3"))!;
    expect(vm.blocks).toHaveLength(1);
    expect(vm.blocks[0]).toMatchObject({ exerciseId: "bench_press", name: "Bench press", pr: true });
    expect(vm.blocks[0].bestE1rm).toBeCloseTo(122.5, 6);
    expect(vm.load).toBeCloseTo(656.25, 6);
    expect(vm.usual).toBeCloseTo((1000 + 1340) / 2, 6);
    expect(vm.usualSessions).toBe(2);
    expect(vm.muscles[0]).toMatchObject({ muscle: "chest" });
    expect([vm.unknownLoad, vm.bodyKg]).toEqual([0, 80]);
  });

  it("moves body weight on bodyweight sets, and counts no load without one", async () => {
    const vm = (await getWorkoutStrength(q(), "w2"))!;
    expect(vm.load).toBeCloseTo(700 + 640, 6);
    expect(vm.blocks.map((b) => b.exerciseId)).toEqual(["back_squat", "pull_up"]);
    expect(vm.blocks[1].bestE1rm).toBeCloseTo(80 * (1 + 8 / 30), 6);
    store = openMemoryStore();
    await store.workouts.putSets("w2", [set("c", "w2", "back_squat", 0, T, 5, 140), set("d", "w2", "pull_up", 1, T + 300, 8, null)]);
    const bare = (await getWorkoutStrength(q(), "w2"))!;
    expect([bare.load, bare.unknownLoad, bare.bodyKg, bare.usual]).toEqual([700, 1, null, null]);
    expect(await getWorkoutStrength(q(), "nothing")).toBeNull();
  });
});

describe("getStrength", () => {
  it("lists sessions newest first, records, exercises and each muscle's freshness", async () => {
    const vm = await getStrength(q());
    expect(vm.any).toBe(true);
    expect(vm.sessions.map((s) => [s.workoutId, s.sets, s.href])).toEqual([
      ["w3", 1, "/workout/w3"],
      ["w2", 2, "/workout/w2"],
      ["w1", 2, "/workout/w1"],
    ]);
    expect(vm.records.map((r) => [r.setId, r.name, r.day])).toEqual([["e", "Bench press", "2026-11-06"]]);
    const bench = vm.exercises.find((x) => x.exerciseId === "bench_press")!;
    expect(bench).toMatchObject({ sessions: 2, lastDay: "2026-11-06" });
    expect(bench.points.map((p) => p.day)).toEqual(["2026-11-02", "2026-11-06"]);
    expect(vm.exercises[0].exerciseId).toBe("bench_press");
    expect(vm.last28.sessions).toBe(3);
    // An hour after a session, more than a usual session's load is still fading: no freshness left.
    expect(vm.muscles.find((m) => m.muscle === "chest")!.freshness).toBe(0);
    expect(vm.muscles.find((m) => m.muscle === "calves")!.freshness).toBeNull();
    // Three days on, both bench sessions have faded (τ 72 h; the second set of w1 two minutes later) against the usual
    // chest load, (1000 + 656.25) / 2.
    const later = await getStrength(q(T + 168 * H));
    expect(later.muscles.find((m) => m.muscle === "chest")!.freshness).toBeCloseTo(1 - (1000 * Math.exp(-168 / 72) + 656.25 * Math.exp(-72 / 72)) / 828.125, 3);
  });

  it("is empty without sets", async () => {
    store = openMemoryStore();
    expect(await getStrength(q())).toMatchObject({ any: false, sessions: [], records: [] });
  });
});

describe("set logger and ids", () => {
  it("opens with the stored sets, quick picks by use and the latest body weight", async () => {
    const vm = await getSetLogger(q(), "w2");
    expect(vm.sets.map((s) => s.id)).toEqual(["c", "d"]);
    expect(vm.recent[0]).toBe("bench_press");
    expect(vm.bodyKg).toBe(80);
  });

  it("keeps an imported copy's sets under the workout recorded in Pulse", async () => {
    const recorded = { schemaVersion: 1, id: "rec1", type: "strength", status: "completed", startedAt: T * 1000, endedAt: (T + H) * 1000, updatedAt: (T + H) * 1000, activeMs: H * 1000, revision: 1, seq: 0, epoch: 0, deviceId: "d", deviceName: null, timeZone: TZ, restingHr: null, maxHr: null, sex: null, estimatedMaxHr: true, algorithmVersion: 1, link: "off", lastBpm: null, lastSampleAt: null, error: null, hcId: "hc-1" } satisfies RecordedWorkout;
    await store.workouts.ingest(recorded, [], 0);
    expect(await resolveStrengthId(q(), "hc-1")).toBe("rec1");
    expect(await resolveStrengthId(q(), "w1")).toBe("w1");
    expect(await resolveStrengthId(q(), "other")).toBe("other");
  });
});
