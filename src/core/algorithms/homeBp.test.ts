import { describe, expect, it } from "vitest";
import { homeCategory, homeWeek, sessionOf, weeklyMeans, type HomeReading } from "./homeBp";

const day = (i: number) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10);
/** Two readings on waking (07:00, 07:02) and two in the evening (21:00, 21:02), each day. */
const week = (first: number, n: number, am: [number, number], pm: [number, number]): HomeReading[] =>
  Array.from({ length: n }, (_, i) => [
    { day: day(first + i), minute: 420, sys: am[0], dia: am[1] },
    { day: day(first + i), minute: 422, sys: am[0], dia: am[1] },
    { day: day(first + i), minute: 1260, sys: pm[0], dia: pm[1] },
    { day: day(first + i), minute: 1262, sys: pm[0], dia: pm[1] },
  ]).flat();

describe("home blood pressure", () => {
  it("puts readings in the morning and evening windows", () => {
    expect([239, 240, 719, 720, 959, 960, 1439].map(sessionOf)).toEqual(["other", "morning", "morning", "other", "other", "evening", "evening"]);
  });

  it("averages a week's morning and evening readings with the first day left out", () => {
    // The first day reads high (a new routine): it is left out of the average.
    const rs = [...week(0, 1, [150, 95], [150, 95]), ...week(1, 6, [132, 84], [124, 78]), { day: day(3), minute: 780, sys: 170, dia: 100 }];
    const w = homeWeek(rs, day(10));
    expect(w).toMatchObject({ status: "ok", from: day(0), to: day(6), leftOut: day(0), days: 6, readings: 24 });
    if (w.status !== "ok") return;
    expect(w.mean).toEqual({ sys: 128, dia: 81, n: 24 });
    expect(w.morning).toEqual({ sys: 132, dia: 84, n: 12 });
    expect(w.evening).toEqual({ sys: 124, dia: 78, n: 12 });
  });

  it("needs three days after the first, inside the latest 7 days", () => {
    expect(homeWeek(week(0, 3, [120, 80], [120, 80]), day(5))).toEqual({ status: "not_enough", from: day(-4), to: day(2), days: 3, readings: 12 });
    // Days 10 apart: only the latest falls in the week.
    expect(homeWeek([...week(0, 3, [120, 80], [120, 80]), ...week(10, 1, [120, 80], [120, 80])], day(12))).toMatchObject({ status: "not_enough", days: 1 });
    // Nothing after `asOf` counts; midday only is nothing.
    expect(homeWeek(week(20, 7, [120, 80], [120, 80]), day(5))).toMatchObject({ status: "not_enough", days: 0 });
    expect(homeWeek([{ day: day(0), minute: 780, sys: 120, dia: 80 }], day(5))).toMatchObject({ status: "not_enough", days: 0 });
    expect(homeWeek(week(0, 4, [120, 80], [120, 80]), day(5))).toMatchObject({ status: "ok", days: 3 });
  });

  it("judges a home average against the home thresholds", () => {
    expect([homeCategory(134, 84, "esh"), homeCategory(135, 80, "esh"), homeCategory(120, 85, "esh")]).toEqual(["below", "high", "high"]);
    expect([homeCategory(119, 79, "aha"), homeCategory(125, 79, "aha"), homeCategory(128, 80, "aha"), homeCategory(131, 70, "aha"), homeCategory(135, 70, "aha"), homeCategory(110, 86, "aha")]).toEqual([
      "normal",
      "elevated",
      "stage1",
      "stage1",
      "stage2",
      "stage2",
    ]);
  });

  it("gives weekly means, oldest first, empty weeks as nulls", () => {
    const w = weeklyMeans(week(8, 7, [130, 80], [120, 70]), day(14), 3);
    expect(w).toEqual([
      { from: day(-6), to: day(0), sys: null, dia: null, n: 0 },
      { from: day(1), to: day(7), sys: null, dia: null, n: 0 },
      { from: day(8), to: day(14), sys: 125, dia: 75, n: 28 },
    ]);
  });
});
