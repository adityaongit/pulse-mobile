import { describe, expect, it } from "vitest";
import { driverEffects, driversConfig, type DriverDay } from "./drivers";

const day = (i: number) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10);
const AS_OF = day(40);

describe("driverEffects", () => {
  it("finds a clear difference and sizes it", () => {
    const days: DriverDay[] = Array.from({ length: 20 }, (_, i) => ({ day: day(20 + i), value: i % 2 ? 130 : 120, factors: { alcohol: i % 2 === 1 } }));
    const [e] = driverEffects(days, AS_OF, "bp");
    expect(e).toMatchObject({ factor: "alcohol", nYes: 10, nNo: 10, meanYes: 130, meanNo: 120, delta: 10, ciLow: 10, ciHigh: 10, label: "higher" });
  });

  it("says no clear effect when the CI spans zero, and not enough data under five days of either", () => {
    const mixed = [100, 140, 100, 140, 100, 140, 140, 100, 140, 100, 140, 100];
    const days: DriverDay[] = mixed.map((v, i) => ({ day: day(28 + i), value: v, factors: { late: i < 6, short: i < 4 } }));
    const out = driverEffects(days, AS_OF, "bp");
    expect(out.find((e) => e.factor === "late")).toMatchObject({ nYes: 6, nNo: 6, delta: 0, label: "no_clear_effect" });
    expect(out.find((e) => e.factor === "short")).toMatchObject({ nYes: 4, nNo: 8, delta: null, label: "not_enough_data" });
    expect(out.map((e) => e.factor)).toEqual(["late", "short"]);
  });

  it("skips unknown factors and days outside the window, whatever their order", () => {
    const days: DriverDay[] = [
      ...Array.from({ length: 12 }, (_, i) => ({ day: day(30 + i - 2), value: i < 6 ? 110 : 100, factors: { stress: i < 6 ? true : i < 11 ? false : null } })),
      { day: day(40 - driversConfig.windowDays), value: 999, factors: { stress: true } },
      { day: day(41), value: 999, factors: { stress: true } },
    ];
    const a = driverEffects(days, AS_OF, "glucose");
    const b = driverEffects([...days].reverse(), AS_OF, "glucose");
    expect(a).toEqual(b);
    expect(a[0]).toMatchObject({ factor: "stress", nYes: 6, nNo: 5, meanYes: 110, meanNo: 100, label: "higher" });
  });
});
