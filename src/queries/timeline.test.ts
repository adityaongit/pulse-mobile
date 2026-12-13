import { describe, expect, it } from "vitest";
import { openMemoryStore } from "@/data/memory";
import type { GlucoseReading, Profile } from "@/data/types";
import type { RecordedWorkout } from "@/live/workout";
import { localMidnight } from "@/lib/time";
import type { QueryCtx } from "./ctx";
import { getTimeline } from "./timeline";

// 2026-03-08 is the spring-forward day in New York: the local day has 23 hours.
const TZ = "America/New_York";
const DAY = "2026-03-08";
const profile: Profile = { birthDate: "1990-01-01", sex: "male", maxHr: null, heightCm: 175, timeZone: TZ };
const entry = (id: string, type: string, ts: number, day: string, data: unknown) => ({ id, type, ts, day, data, createdAt: ts, source: "pulse" as const });

describe("timeline", () => {
  it("puts the day's events in time order, keeps to the local day, folds a sensor day into one line", async () => {
    const store = openMemoryStore();
    const lo = localMidnight(DAY, TZ);
    const hi = localMidnight("2026-03-09", TZ);
    expect(hi - lo).toBe(23 * 3600);
    const at = (h: number) => hi - (24 - h) * 3600; // local clock hour on this day, counted back from the next midnight
    await store.addLoggedEntries([
      entry("w-late", "hydration-log", hi - 30 * 60, DAY, { ml: 250 }),
      entry("w-next", "hydration-log", hi + 10 * 60, "2026-03-09", { ml: 250 }),
      entry("meal", "nutrition-log", at(12), DAY, { kcal: 600, meal: "lunch" }),
    ]);
    // A sensor every 5 minutes: 100 mg/dL, 150 in the hour after lunch.
    const glucose: GlucoseReading[] = [];
    for (let ts = lo; ts < hi; ts += 300) {
      const mgdl = ts > at(12) && ts <= at(13) ? 150 : 100;
      glucose.push({ id: `g${ts}`, ts, day: DAY, mgdl, specimenSource: null, mealType: null, relationToMeal: null, sourceApplication: null });
    }
    await store.upsertGlucose(glucose);
    await store.upsertBloodPressure([{ id: "bp1", ts: at(8), day: DAY, systolicMmhg: 128, diastolicMmhg: 82, quality: "direct", importedAt: lo }]);
    await store.upsertHealthRecords([{ id: "ecg:1", kind: "ecg", ts: at(9), day: DAY, data: { result: "NORMAL_SINUS_RHYTHM", avgBpm: 61 } }]);
    const start = at(18) * 1000;
    const recorded = { schemaVersion: 1, id: "rec1", type: "strength", status: "completed", startedAt: start, endedAt: start + 3600_000, updatedAt: start + 3600_000, activeMs: 3600_000, revision: 1, seq: 0, epoch: 0, deviceId: "d", deviceName: null, timeZone: TZ, restingHr: null, maxHr: null, sex: null, estimatedMaxHr: true, algorithmVersion: 1, link: "off", lastBpm: null, lastSampleAt: null, error: null } satisfies RecordedWorkout;
    await store.workouts.ingest(recorded, [], 0);
    await store.workouts.putSets("rec1", [0, 1, 2].map((i) => ({ id: `s${i}`, workoutId: "rec1", exerciseId: "bench_press", setIndex: i, reps: 8, weightKg: 60, rpe: null, ts: at(18) + i * 120 })));
    await store.setJournal({ day: DAY, tag: "alcohol", value: 1 });

    const ctx: QueryCtx = { store, profile, timeZone: TZ, today: "2026-03-10", now: hi + 86_400, sync: { lastSyncTs: null, firstDay: null, lastError: null } };
    const vm = await getTimeline(ctx, DAY);
    expect(vm.events.map((e) => e.kind)).toEqual(["glucose", "bp", "ecg", "food", "workout", "water"]);
    expect(vm.events.map((e) => e.ts)).toEqual([...vm.events.map((e) => e.ts)].sort((a, b) => a - b));
    expect(vm.events.find((e) => e.kind === "water")?.id).toBe("w-late");
    const sensor = vm.events[0];
    expect(sensor.detail).toContain(String(glucose.length));
    expect(vm.events.find((e) => e.kind === "food")?.glucose?.rise).toBe(50);
    expect(vm.events.find((e) => e.kind === "workout")).toMatchObject({ sets: 3, href: "/workout/rec1" });
    expect(vm.events.find((e) => e.kind === "ecg")?.href).toBe("/ecg?id=ecg%3A1");
    expect(vm.journal).toHaveLength(1);
    expect(vm.cycle).toBeNull();
  });

  it("folds a sensor's first hours of today into its line, from the days before", async () => {
    const store = openMemoryStore();
    const today = "2026-03-10";
    const lo = localMidnight("2026-03-09", TZ);
    const until = localMidnight(today, TZ) + 3 * 3600;
    const glucose: GlucoseReading[] = [];
    for (let ts = lo; ts < until; ts += 300) glucose.push({ id: `g${ts}`, ts, day: ts < until - 3 * 3600 ? "2026-03-09" : today, mgdl: 100, specimenSource: null, mealType: null, relationToMeal: null, sourceApplication: "com.example.cgm" });
    await store.upsertGlucose(glucose);
    const ctx: QueryCtx = { store, profile, timeZone: TZ, today, now: until, sync: { lastSyncTs: null, firstDay: null, lastError: null } };
    const vm = await getTimeline(ctx, today);
    expect(vm.events.map((e) => [e.kind, e.id])).toEqual([["glucose", `glucose:${today}`]]);
  });

  it("is empty for a day without anything", async () => {
    const store = openMemoryStore();
    const ctx: QueryCtx = { store, profile, timeZone: TZ, today: DAY, now: localMidnight(DAY, TZ) + 3600, sync: { lastSyncTs: null, firstDay: null, lastError: null } };
    expect(await getTimeline(ctx, DAY)).toMatchObject({ events: [], journal: [], cycle: null });
  });
});
