import { beforeEach, describe, expect, it } from "vitest";
import { addDays } from "@/core/algorithms/cycle";
import { openMemoryStore } from "@/data/memory";
import type { LoggedEntryRow, Store } from "@/data/store";
import { emptyMetrics, type Profile } from "@/data/types";
import { localMidnight } from "@/lib/time";
import type { QueryCtx } from "./ctx";
import { getCycle, getCycleNote } from "./cycle";

const TZ = "Europe/Paris";
let store: Store;
let profile: Profile;
const q = (today: string): QueryCtx => ({ store, profile, timeZone: TZ, today, now: localMidnight(today, TZ) + 20 * 3600, sync: { lastSyncTs: null, firstDay: null, lastError: null } });
const STARTS = ["2026-01-01", "2026-01-29", "2026-02-26", "2026-03-26"];
const period = (start: string, days = 5, spotting = false): LoggedEntryRow => ({
  id: `p-${start}`,
  type: "menstrual-period",
  ts: localMidnight(start, TZ),
  day: start,
  data: { start, end: addDays(start, days - 1), flow: spotting ? "SPOTTING" : "MEDIUM", ...(spotting ? { spotting: true } : {}) },
  createdAt: 0,
  source: "health_connect",
});
/** Days 13 or fewer before a cycle's next start are luteal (counted back 13, the window ±2 ends 11 before). */
const luteal = (day: string) => STARTS.slice(1).some((n) => day < n && day > addDays(n, -11));

beforeEach(async () => {
  store = openMemoryStore();
  profile = { birthDate: "1994-05-01", sex: "female", maxHr: null, heightCm: 168, timeZone: TZ };
  await store.addLoggedEntries([...STARTS.map((s) => period(s)), period("2026-03-10", 1, true)]);
  const rows = [];
  for (let d = "2026-01-01"; d <= "2026-04-05"; d = addDays(d, 1)) rows.push({ ...emptyMetrics(d), hrvMs: luteal(d) ? 40 : 50, nightlyTempC: luteal(d) ? 33.8 : 33.5, tempBaselineC: 33.5 });
  await store.upsertMetrics(rows);
});

describe("getCycle", () => {
  it("shows nothing for a male profile", async () => {
    profile = { ...profile, sex: "male" };
    expect(await getCycle(q("2026-04-05"))).toMatchObject({ show: false, current: null, cycles: [] });
    expect(await getCycleNote(q("2026-04-05"))).toBeNull();
  });

  it("makes cycles from logged periods, spotting aside, and predicts the next", async () => {
    const vm = await getCycle(q("2026-04-05"));
    // The skin temperature rises 0.3 °C ten days before each period: three shifts give an own luteal length of 11.
    expect(vm).toMatchObject({ show: true, periods: 4, completed: 3, late: 0, luteal: { days: 11, own: true } });
    expect(vm.cycles[1].ovulation).toEqual({ day: "2026-03-15", low: "2026-03-14", high: "2026-03-16", from: "temperature" });
    expect(vm.current).toMatchObject({ start: "2026-03-26", day: 11, phase: "follicular" });
    expect(vm.prediction).toEqual({ day: "2026-04-23", early: "2026-04-23", late: "2026-04-23" });
    expect(vm.stats).toMatchObject({ n: 3, median: 28 });
    expect(vm.cycles.map((c) => c.start)).toEqual(["2026-03-26", "2026-02-26", "2026-01-29", "2026-01-01"]);
  });

  it("knows each phase's usual values from earlier cycles", async () => {
    const vm = await getCycle(q("2026-04-05"));
    expect(vm.norms.hrv.luteal).toMatchObject({ mean: 40, cycles: 3 });
    expect(vm.norms.hrv.follicular).toMatchObject({ mean: 50, cycles: 3 });
    expect(vm.norms.temp.luteal?.mean).toBeCloseTo(0.3, 6);
    expect(vm.norms.rhr).toEqual({});
    expect(vm.todayValues).toMatchObject({ hrv: 50, temp: 0 });
  });

  it("counts the days past the window when no period comes", async () => {
    const vm = await getCycle(q("2026-05-01"));
    expect(vm.current).toMatchObject({ day: 37, phase: "luteal" });
    expect(vm.late).toBe(8);
    expect(await getCycleNote(q("2026-05-01"))).toMatchObject({ day: 37, phase: "luteal", estimated: true, rhrShift: null, late: 8 });
    expect(await getCycleNote(q("2026-06-30"))).toEqual({ day: null, phase: null, estimated: false, rhrShift: null, next: null, late: 0 });
  });
});
