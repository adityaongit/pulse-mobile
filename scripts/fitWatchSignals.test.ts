// The fit script's arithmetic on made-up data with known answers, and that it reads a person the way the app reads a month.
// No participant's data is in the repo.
import { describe, expect, it } from "vitest";
import { watchValues, type WatchDay } from "../src/core/algorithms/watchSignals";
import { auroc, chi2Tail, fit, outOfFold, person, predict } from "./fitWatchSignals";

describe("fit", () => {
  it("recovers a line it was given, and shrinks it under a heavy ridge", () => {
    const X = Array.from({ length: 40 }, (_, i) => [i, (i * 7) % 11]);
    const y = X.map(([a, b]) => 2 + 3 * a - 0.5 * b);
    const exact = fit(X, y, false, 0);
    expect(exact.intercept).toBeCloseTo(2, 8);
    expect(exact.coef[0]).toBeCloseTo(3, 8);
    expect(exact.coef[1]).toBeCloseTo(-0.5, 8);
    expect(predict(exact, [10, 4])).toBeCloseTo(30, 8);
    expect(Math.abs(fit(X, y, false, 100).coef[0])).toBeLessThan(3);
  });

  it("gives a yes/no input the log odds ratio of its 2 × 2 table", () => {
    // 40 of 100 with the input have the condition, 20 of 100 without it.
    const X = Array.from({ length: 200 }, (_, i) => [i < 100 ? 1 : 0]);
    const y = X.map((_x, i) => (i < 40 || (i >= 100 && i < 120) ? 1 : 0));
    const m = fit(X, y, true, 0);
    expect(m.intercept).toBeCloseTo(Math.log(20 / 80), 8);
    expect(m.coef[0]).toBeCloseTo(Math.log((40 / 60) / (20 / 80)), 8);
  });
});

describe("auroc", () => {
  it("counts the pairs put in the right order, ties as half", () => {
    expect(auroc([1, 2, 3, 4], [false, false, true, true])).toBe(1);
    expect(auroc([4, 3, 2, 1], [false, false, true, true])).toBe(0);
    expect(auroc([5, 5, 5, 5], [false, true, false, true])).toBe(0.5);
    expect(auroc([1, 2, 2, 3], [false, true, false, true])).toBe(0.875);
  });
});

describe("outOfFold", () => {
  it("scores each person with a formula that never saw them", () => {
    const X = Array.from({ length: 50 }, (_, i) => [i]);
    // One wild value: every formula that saw it is thrown far off, its own score isn't.
    const y = X.map(([a]) => (a === 7 ? 1e6 : a));
    const scores = outOfFold(X, y, false, 3);
    expect(scores).toHaveLength(3);
    for (const s of scores) {
      expect(Math.abs(s[7] - 7)).toBeLessThan(1);
      expect(s.filter((v, i) => Math.abs(v - i) > 1000).length).toBeGreaterThan(30);
    }
    expect(outOfFold(X, y, false, 3)).toEqual(scores);
  });
});

it("chi2Tail matches the table", () => {
  expect(chi2Tail(5.9915, 2)).toBeCloseTo(0.05, 4);
  expect(chi2Tail(9.4877, 4)).toBeCloseTo(0.05, 4);
});

describe("person", () => {
  const people = [
    { age: 35, sex: "Female", rhr: 58, hrv: 45, steps: 9500, bedMin: 456 },
    { age: 52, sex: "Male", rhr: 70, hrv: 28, steps: 6000, bedMin: 420 },
    { age: 68, sex: "Female", rhr: 66, hrv: 20, steps: 4000, bedMin: 474 },
  ];

  it("reads three made-up people as the app reads their days", () => {
    for (const p of people) {
      const days = Array.from({ length: 20 }, (_, i): WatchDay => {
        const s = (i % 5) - 2;
        return { rhr: p.rhr + s, hrv: p.hrv + s * 3, steps: p.steps + s * 900, bedH: (p.bedMin + s * 40) / 60 };
      });
      const bedMin = days.map((d) => d.bedH * 60);
      const sd = Math.sqrt(bedMin.reduce((a, b) => a + (b - p.bedMin) ** 2, 0) / (bedMin.length - 1));
      // The file's columns and units: beats, milliseconds and steps as they are, sleep in minutes.
      const { x } = person({ age: p.age, sex: p.sex, RHR_FreeLiving_mean: p.rhr, HRV_FreeLiving_mean: p.hrv, STEPS_Daily_mean: p.steps, SLEEP_Duration_mean: p.bedMin, SLEEP_Duration_std: sd });
      for (const [f, v] of Object.entries(watchValues(days))) expect(x[f as keyof typeof x], `${p.age} ${f}`).toBeCloseTo(v, 10);
      expect(x).toMatchObject({ age: p.age, female: p.sex === "Female" ? 1 : 0 });
    }
  });

  it("treats the file's −1 for a missing HRV as missing", () => {
    expect(person({ HRV_FreeLiving_mean: -1 }).x.lnHrv).toBeNaN();
  });
});
