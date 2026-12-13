import { describe, expect, it } from "vitest";
import { openMemoryStore } from "@/data/memory";
import type { Profile } from "@/data/types";
import { saveSets } from "./strength";

const TZ = "Asia/Bangkok";
const profile: Profile = { birthDate: "1990-01-01", sex: "male", maxHr: null, heightCm: 175, timeZone: TZ };

describe("saveSets", () => {
  it("replaces a workout's sets in order, timed at the start unless a set has its own time", async () => {
    const store = openMemoryStore();
    const c = { store, profile, timeZone: TZ };
    const r = await saveSets(c, "w1", 1_800_000_000, [
      { exerciseId: "bench_press", reps: 5, weightKg: 100, rpe: 8 },
      { exerciseId: "custom:Sled push", reps: 20, weightKg: null, rpe: null, ts: 1_800_000_600 },
    ]);
    expect(r).toEqual({ ok: true, data: { count: 2 } });
    const sets = await store.workouts.sets("w1");
    expect(sets.map((s) => [s.exerciseId, s.setIndex, s.ts, s.weightKg])).toEqual([
      ["bench_press", 0, 1_800_000_000, 100],
      ["custom:Sled push", 1, 1_800_000_600, null],
    ]);
    expect(await saveSets(c, "w1", 1_800_000_000, [])).toEqual({ ok: true, data: { count: 0 } });
    expect(await store.workouts.sets("w1")).toEqual([]);
  });

  it("refuses unknown exercises, empty custom names and impossible numbers", async () => {
    const c = { store: openMemoryStore(), profile, timeZone: TZ };
    for (const bad of [
      { exerciseId: "squatz", reps: 5, weightKg: 100, rpe: null },
      { exerciseId: "custom:", reps: 5, weightKg: 100, rpe: null },
      { exerciseId: "bench_press", reps: 0, weightKg: 100, rpe: null },
      { exerciseId: "bench_press", reps: 5, weightKg: -1, rpe: null },
      { exerciseId: "bench_press", reps: 5, weightKg: 100, rpe: 11 },
    ]) {
      expect((await saveSets(c, "w1", 1_800_000_000, [bad])).ok).toBe(false);
    }
    expect(await c.store.workouts.sets("w1")).toEqual([]);
  });
});
