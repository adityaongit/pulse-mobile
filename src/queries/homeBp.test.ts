import { beforeEach, describe, expect, it } from "vitest";
import { saveTrend } from "@/actions/labs";
import { openMemoryStore } from "@/data/memory";
import type { Store } from "@/data/store";
import type { BloodPressureReading, Profile } from "@/data/types";
import { fromWall } from "@/lib/time";
import type { QueryCtx } from "./ctx";
import { getHomeBp } from "./homeBp";

const TZ = "Europe/Berlin";
const TODAY = "2026-12-13";
const NOW = fromWall(`${TODAY}T20:00`, TZ);
let store: Store;
let profile: Profile;
const q = (): QueryCtx => ({ store, profile, timeZone: TZ, today: TODAY, now: NOW, sync: { lastSyncTs: null, firstDay: null, lastError: null } });
const day = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const bp = (d: string, time: string, sys: number, dia: number, quality: BloodPressureReading["quality"] = "direct"): BloodPressureReading => ({
  id: `${d}-${time}-${quality}`,
  ts: fromWall(`${d}T${time}`, TZ),
  day: d,
  systolicMmhg: sys,
  diastolicMmhg: dia,
  quality,
  importedAt: NOW,
});

beforeEach(() => {
  store = openMemoryStore();
  profile = { birthDate: "1975-03-01", sex: "female", maxHr: null, heightCm: 165, timeZone: TZ };
});

describe("getHomeBp", () => {
  it("averages the latest home week, leaves wearable estimates out and judges it by the chosen guideline", async () => {
    const rows: BloodPressureReading[] = [];
    for (let i = 6; i >= 0; i--) rows.push(bp(day(i), "07:10", i === 6 ? 160 : 138, 86), bp(day(i), "21:30", i === 6 ? 160 : 130, 82));
    rows.push(bp(day(1), "13:00", 180, 100), bp(day(2), "08:00", 100, 60, "derived"));
    await store.upsertBloodPressure(rows);
    let vm = await getHomeBp(q());
    expect(vm.week).toMatchObject({ status: "ok", from: day(6), to: day(0), leftOut: day(6), days: 6, readings: 12, mean: { sys: 134, dia: 84, n: 12 } });
    expect(vm.category).toBe("stage1");
    expect(vm.morning30).toMatchObject({ n: 7 });
    expect(vm.readings90).toBe(15);
    expect(vm.derived90).toBe(1);
    expect(vm.weekly.at(-1)).toMatchObject({ from: day(6), to: day(0), n: 14 });

    profile = { ...profile, display: { bp: "esh" } } as Profile;
    vm = await getHomeBp(q());
    expect(vm.guideline).toBe("esh");
    expect(vm.category).toBe("below");
  });

  it("says how far a short week is from the protocol, and reads the monthly trend", async () => {
    await store.upsertBloodPressure([bp(day(1), "07:00", 120, 80), bp(day(0), "07:00", 122, 80)]);
    await saveTrend({ store, profile, timeZone: TZ, nowS: () => NOW }, "bp", { month: "2026-11", level: "typical" });
    const vm = await getHomeBp(q());
    expect(vm.week).toEqual({ status: "not_enough", from: day(6), to: day(0), days: 2, readings: 2 });
    expect(vm.category).toBeNull();
    expect(vm.trends.map((t) => [t.month, t.level])).toEqual([["2026-11", "typical"]]);
  });

  it("has the watch's signal with or without a cuff, and knows which it is", async () => {
    let vm = await getHomeBp(q());
    expect(vm).toMatchObject({ cuff: false, signal: { kind: "bp", month: "2026-12", days: 0, level: null } });
    // A wearable's estimate isn't a cuff reading; one from a cuff counts however old it is.
    await store.upsertBloodPressure([bp(day(2), "07:00", 118, 76, "derived")]);
    expect((await getHomeBp(q())).cuff).toBe(false);
    await store.upsertBloodPressure([bp(day(300), "07:00", 124, 80)]);
    vm = await getHomeBp(q());
    expect(vm).toMatchObject({ cuff: true, readings90: 0 });
  });

  it("sets morning systolic against the day before's journal", async () => {
    const rows: BloodPressureReading[] = [];
    for (let i = 0; i < 20; i++) {
      const alcohol = i % 2 === 0;
      await store.setJournal({ day: day(i + 1), tag: "alcohol", value: alcohol ? 1 : 0 });
      rows.push(bp(day(i), "07:00", alcohol ? 132 : 122, 80));
    }
    await store.upsertBloodPressure(rows);
    const vm = await getHomeBp(q());
    expect(vm.drivers[0]).toMatchObject({ factor: "tag:alcohol", name: "Alcohol the day before", nYes: 10, nNo: 10, delta: 10, label: "higher" });
  });
});
