// Trends over the 180-day demo seed (halo's seed and pipeline, the in-memory Store).
import { beforeAll, describe, expect, it } from "vitest";
import { MemoryStore } from "@/data/memory";
import { seedDemo } from "@/data/seed";
import type { Profile } from "@/data/types";
import { addDays } from "@/lib/time";
import { RANGES } from "@/lib/url";
import { runPipeline } from "@/pipeline";
import { historyFrame } from "@/screens/trends/trendViewLayout";
import type { QueryCtx } from "./ctx";
import { getTrends, recordsOf } from "./trends";

const TZ = "Asia/Kolkata";
const TODAY = "2026-10-02";
const NOW = Date.parse("2026-10-02T14:00:00+05:30") / 1000;
const PROFILE: Profile = { birthDate: "1990-01-01", sex: "male", maxHr: 183, heightCm: 178, timeZone: TZ };
let store: MemoryStore;
beforeAll(async () => {
  store = new MemoryStore();
  await seedDemo(store, { today: TODAY, timeZone: TZ, now: NOW });
  await runPipeline(store, PROFILE, { today: TODAY });
}, 120_000);

// Scores are causal, so reading the store as of an earlier day is that day's view.
const ctxOn = (today: string): QueryCtx => ({ store, profile: PROFILE, timeZone: TZ, today, now: NOW, sync: { lastSyncTs: NOW, firstDay: addDays(TODAY, -179), lastError: null } });

describe("getTrends", () => {
  // #147: Recovery is provisional for its first 60 days, and the chart left provisional days out of its average, so
  // a new install's Recovery chart was empty while the averages under it had values.
  it("draws Recovery while every day is still provisional", async () => {
    const vm = await getTrends("recovery", ctxOn(addDays(TODAY, -140)));
    const values = (vm.points.value ?? []).filter((p) => p.value !== null);
    expect(values.length).toBeGreaterThan(7);
    expect(values.every((p) => p.provisional && !p.partial)).toBe(true);
    // As TrendsScreen hands the points to its chart.
    const points = vm.points.value!.map((p) => ({ date: p.day, value: p.value, provisional: p.provisional, partial: p.partial }));
    for (const range of RANGES) {
      const average = vm.periods.find((p) => p.range === range)!.average.value;
      expect(average, range).not.toBeNull();
      expect(historyFrame(points, range, false).average, range).toBeCloseTo(average!, 6);
    }
  });

  it("keeps today's running total out of the chart's average", async () => {
    const vm = await getTrends("steps", ctxOn(TODAY));
    const points = vm.points.value!.map((p) => ({ date: p.day, value: p.value, provisional: p.provisional, partial: p.partial }));
    expect(points.at(-1)!.partial).toBe(true);
    expect(historyFrame(points, "w", false).average).toBeCloseTo(vm.periods[0].average.value!, 6);
  });
});

describe("personal records (#24)", () => {
  it("are the highest and lowest settled days, first on a tie, without provisional days", () => {
    const p = (day: string, value: number | null, provisional?: boolean) => ({ day, value, ...(provisional && { provisional }) });
    expect(recordsOf([p("2026-01-01", 40), p("2026-01-02", 70), p("2026-01-03", 70), p("2026-01-04", 30), p("2026-01-05", 90, true), p("2026-01-06", null)])).toEqual({
      high: { value: 70, day: "2026-01-02" },
      low: { value: 30, day: "2026-01-04" },
    });
    expect(recordsOf([p("2026-01-01", null)])).toEqual({ high: null, low: null });
  });
});
