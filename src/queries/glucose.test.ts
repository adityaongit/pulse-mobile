import { beforeEach, describe, expect, it } from "vitest";
import { openMemoryStore } from "@/data/memory";
import type { Store } from "@/data/store";
import type { GlucoseReading, Profile } from "@/data/types";
import { fromWall, localDay } from "@/lib/time";
import type { QueryCtx } from "./ctx";
import { getGlucose, mealResponsesOn } from "./glucose";

const TZ = "Asia/Tokyo";
const TODAY = "2026-12-13";
const NOW = fromWall(`${TODAY}T22:00`, TZ);
let store: Store;
const profile: Profile = { birthDate: "1985-01-01", sex: "male", maxHr: null, heightCm: 180, timeZone: TZ };
const q = (): QueryCtx => ({ store, profile, timeZone: TZ, today: TODAY, now: NOW, sync: { lastSyncTs: null, firstDay: null, lastError: null } });
const day = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const reading = (ts: number, mgdl: number, relationToMeal: string | null = null, specimen = "INTERSTITIAL_FLUID"): GlucoseReading => ({
  id: `g-${ts}`,
  ts,
  day: localDay(ts, TZ),
  mgdl,
  specimenSource: specimen,
  mealType: null,
  relationToMeal,
  sourceApplication: "com.example.cgm",
});
/** A sensor every 15 minutes over `days` days ending today at 22:00: 100, rising to 160 for the hour after each 12:00 lunch. */
function sensor(days: number) {
  const out: GlucoseReading[] = [];
  const start = fromWall(`${day(days - 1)}T00:00`, TZ);
  for (let ts = start; ts <= NOW; ts += 900) {
    const lunch = fromWall(`${localDay(ts, TZ)}T12:00`, TZ);
    const t = (ts - lunch) / 60;
    out.push(reading(ts, t > 0 && t <= 60 ? 100 + t : t > 60 && t <= 120 ? 160 - (t - 60) : 100));
  }
  return out;
}
const food = (id: string, d: string, time: string, name: string, carbs: number) => ({ id, type: "nutrition-log", ts: fromWall(`${d}T${time}`, TZ), day: d, data: { name, meal: "LUNCH", kcal: 500, protein: 20, carbs, fat: 10 }, createdAt: NOW, source: "pulse" as const });

beforeEach(() => {
  store = openMemoryStore();
});

describe("getGlucose", () => {
  it("is empty with no readings", async () => {
    expect(await getGlucose(q())).toMatchObject({ kind: "none", cgm: null, meals: [], spot: null, drivers: [] });
  });

  it("summarises a sensor's 14 days and reads each logged meal", async () => {
    await store.upsertGlucose(sensor(14));
    await store.addLoggedEntries([food("f1", day(1), "12:00", "Ramen", 80), food("f2", day(1), "12:10", "Gyoza", 20), food("f3", day(0), "12:00", "Rice bowl", 90)]);
    const vm = await getGlucose(q());
    expect(vm.kind).toBe("cgm");
    expect(vm.cgm?.summary).toMatchObject({ days: 14, sufficient: true });
    expect(vm.cgm?.summary.gmi).not.toBeNull();
    expect(vm.cgm?.summary.ranges.inRange).toBe(1);
    expect(vm.cgm?.days).toHaveLength(14);
    expect(vm.cgm?.profile[12]?.p75).toBeGreaterThan(100);
    expect(vm.meals.map((m) => [m.day, m.time, m.foods, m.carbs, m.response.rise, m.response.minutesToPeak])).toEqual([
      [day(0), "12:00", ["Rice bowl"], 90, 60, 60],
      [day(1), "12:00", ["Ramen", "Gyoza"], 100, 60, 60],
    ]);
    expect(vm.meals[0].response.iauc).toBeCloseTo(3600, 6);
    const chips = await mealResponsesOn(q(), day(1));
    expect([...chips.keys()].sort()).toEqual(["f1", "f2"]);
  });

  it("keeps a sensor's partial day (this morning) with the sensor, and a meter's reading apart", async () => {
    const morning = fromWall(`${TODAY}T07:00`, TZ);
    const cgm = sensor(14).filter((r) => r.ts <= morning).map((r) => ({ ...r, specimenSource: null }));
    const meter = { ...reading(fromWall(`${TODAY}T06:30`, TZ), 95, "FASTING", "CAPILLARY_BLOOD"), id: "m1", sourceApplication: "com.example.meter" };
    await store.upsertGlucose([...cgm, meter]);
    const vm = await getGlucose(q());
    expect(vm.kind).toBe("cgm");
    expect(vm.cgm?.days.at(-1)?.day).toBe(TODAY);
    expect(vm.spot?.recent.map((r) => r.id)).toEqual(["m1"]);
  });

  it("reads a meter's readings by their relation to a meal", async () => {
    const at = (d: string, time: string) => fromWall(`${d}T${time}`, TZ);
    await store.upsertGlucose([reading(at(day(3), "07:00"), 96, "FASTING", "CAPILLARY_BLOOD"), reading(at(day(2), "07:00"), 102, "FASTING", "CAPILLARY_BLOOD"), reading(at(day(2), "14:00"), 140, "AFTER_MEAL", "CAPILLARY_BLOOD")]);
    const vm = await getGlucose(q());
    expect(vm.kind).toBe("spot");
    expect(vm.cgm).toBeNull();
    expect(vm.spot).toMatchObject({ fasting: { mean: 99, n: 2 }, beforeMeal: null, afterMeal: { mean: 140, n: 1 } });
    expect(vm.spot?.recent.map((r) => [r.day, r.time, r.mgdl])).toEqual([
      [day(2), "14:00", 140],
      [day(2), "07:00", 102],
      [day(3), "07:00", 96],
    ]);
  });
});
