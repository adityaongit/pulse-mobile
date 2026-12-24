import { describe, expect, it } from "vitest";
import { bestsOf } from "./activity";
import { travelTotals } from "./travelTotals";

const ex = (id: string, day: string, type: string, min: number, m: number | null) => ({ id, day, startTs: 0, endTs: min * 60, type, name: null, calories: null, distanceM: m });

describe("running totals (#83)", () => {
  // 2026-10-07 is a Wednesday: its week runs 10-05 to 10-11, the one before 09-28 to 10-04.
  const all = [
    ex("a", "2026-10-06", "RUNNING", 30, 5000),
    ex("b", "2026-10-07", "RUNNING", 60, 10_000),
    ex("c", "2026-10-02", "RUNNING", 25, 4000),
    ex("d", "2026-09-15", "RUNNING", 40, null),
    ex("e", "2026-10-08", "RUNNING", 20, 3000), // after today: not counted
    ex("f", "2026-10-06", "STRENGTH_TRAINING", 45, null),
  ];
  it("adds this week and month against the ones before, per kind", () => {
    const t = travelTotals(all, "2026-10-07");
    expect(t.run).toEqual({
      week: { km: 15, minutes: 90, count: 2 },
      lastWeek: { km: 4, minutes: 25, count: 1 },
      month: { km: 19, minutes: 115, count: 3 },
      lastMonth: { km: 0, minutes: 40, count: 1 },
    });
    expect(t.walk).toBeUndefined();
  });
});

describe("a run against earlier runs (#83)", () => {
  const run = (id: string, t: number, min: number, m: number) => ({ id, day: "2026-10-01", startTs: t, endTs: t + min * 60, type: "RUNNING", name: null, calories: null, distanceM: m });
  const earlier = [run("a", 100, 30, 5000), run("b", 200, 50, 8000), run("c", 300, 25, 4000)];
  it("names the longest and the fastest pace, once there are 3 earlier", () => {
    expect(bestsOf(run("x", 400, 60, 9000), earlier)).toEqual({ longest: true, fastest: false, of: 3 });
    expect(bestsOf(run("x", 400, 20, 4000), earlier)).toEqual({ longest: false, fastest: true, of: 3 });
    expect(bestsOf(run("x", 400, 40, 6000), earlier)).toBeNull();
    expect(bestsOf(run("x", 250, 60, 9000), earlier)).toBeNull(); // only 2 before it
  });
});
