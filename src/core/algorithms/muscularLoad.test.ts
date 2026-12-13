import { describe, expect, it } from "vitest";
import { exerciseOf } from "@/lib/exercises";
import { effortOf, epley, fatigueAt, freshness, movedKg, personalRecords, sessionsOf, setLoad, spread, usualSession, type LoadedSet, type LoadSet } from "./muscularLoad";

const T0 = 1_800_000_000;
const set = (id: string, workoutId: string, exerciseId: string, hoursIn: number, reps: number, weightKg: number | null, rpe: number | null = null): LoadSet => ({ id, workoutId, exerciseId, ts: T0 + hoursIn * 3600, reps, weightKg, rpe });

describe("set load", () => {
  it("estimates the one-repetition maximum by Epley", () => {
    expect(epley(100, 1)).toBe(100);
    expect(epley(100, 5)).toBeCloseTo(116.667, 3);
    expect(epley(80, 10)).toBeCloseTo(106.667, 3);
    expect([epley(null, 5), epley(100, 0)]).toEqual([null, null]);
  });

  it("scales effort with RPE, 8 being 1", () => {
    expect([effortOf(null), effortOf(8), effortOf(10), effortOf(4), effortOf(2)]).toEqual([1, 1, 1.25, 0.5, 0.5]);
  });

  it("moves body weight on bodyweight exercises, plus added weight, and nothing unknown", () => {
    expect(movedKg(exerciseOf("pull_up"), null, 80)).toBe(80);
    expect(movedKg(exerciseOf("pull_up"), 10, 80)).toBe(90);
    expect(movedKg(exerciseOf("push_up"), null, 80)).toBeCloseTo(52, 6);
    expect(movedKg(exerciseOf("push_up"), null, null)).toBeNull();
    expect(movedKg(exerciseOf("bench_press"), null, 80)).toBeNull();
    expect(setLoad(set("a", "w", "bench_press", 0, 5, 100, 10), exerciseOf("bench_press"), null)).toBe(625);
  });

  it("gives primary muscles the load and secondary half", () => {
    const m = spread(1000, exerciseOf("bench_press"));
    expect([m.chest, m.shoulders, m.triceps, m.quads]).toEqual([1000, 500, 500, 0]);
  });
});

describe("sessions and freshness", () => {
  const loaded = (s: LoadSet): LoadedSet => ({ ...s, load: setLoad(s, exerciseOf(s.exerciseId), 80) });
  const sets = [set("1", "w1", "bench_press", 0, 5, 100), set("2", "w1", "bench_press", 0.05, 5, 100), set("3", "w2", "back_squat", 48, 5, 140), set("4", "w3", "bench_press", 96, 5, 100)].map(loaded);

  it("groups sets into sessions and finds the usual session before one", () => {
    const ss = sessionsOf(sets, exerciseOf);
    expect(ss.map((s) => [s.workoutId, s.load, s.sets])).toEqual([
      ["w1", 1000, 2],
      ["w2", 700, 1],
      ["w3", 500, 1],
    ]);
    const u = usualSession(ss, T0 + 96 * 3600);
    expect(u).toMatchObject({ load: 850, n: 2 });
    expect(u.muscles.chest).toBe(1000);
    expect(u.muscles.quads).toBe(700);
  });

  it("fades fatigue with each muscle's time constant", () => {
    const f = fatigueAt(sets.slice(0, 1), exerciseOf, T0 + 72 * 3600);
    expect(f.chest).toBeCloseTo(500 * Math.exp(-1), 6);
    expect(f.triceps).toBeCloseTo(250 * Math.exp(-72 / 48), 6);
    expect(fatigueAt(sets, exerciseOf, T0 - 1).chest).toBe(0);
    const fresh = freshness(f, { chest: 500, triceps: 250 });
    expect(fresh.chest).toBeCloseTo(1 - Math.exp(-1), 6);
    expect(fresh.quads).toBeNull();
  });

  it("marks a set that beats every earlier one of its exercise", () => {
    const prs = personalRecords([set("a", "w1", "bench_press", 0, 5, 100), set("b", "w2", "bench_press", 48, 3, 105), set("c", "w3", "bench_press", 96, 5, 105), set("d", "w3", "pull_up", 96, 5, null)], exerciseOf, () => 80);
    expect(prs.map((p) => p.setId)).toEqual(["c"]);
    expect(prs[0].e1rm).toBeCloseTo(122.5, 6);
    expect(prs[0].previous).toBeCloseTo(116.667, 3);
  });

  it("reads sets logged at the same time in the order given, whatever their ids", () => {
    const sets = [set("z", "w1", "back_squat", 0, 5, 100), set("a", "w1", "back_squat", 0, 5, 110)];
    expect(personalRecords(sets, exerciseOf, () => 80).map((p) => p.setId)).toEqual(["a"]);
  });
});
