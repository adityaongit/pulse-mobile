import { describe, expect, it } from "vitest";
import { addDays, cycleHistory, cycleOn, periodsOf, phaseOf, temperatureShift, type CycleSigns } from "./cycle";

const NONE: CycleSigns = { lhPositive: [], temps: new Map() };
const fivePeriods = (starts: string[]) => periodsOf(starts.map((s) => ({ start: s, end: addDays(s, 4) })));
const REGULAR = ["2026-01-01", "2026-01-29", "2026-02-26", "2026-03-26"];

describe("periods", () => {
  it("merges bleeding at most one day apart, overlapping or not, and keeps a two-day gap apart", () => {
    expect(periodsOf([{ start: "2026-01-01", end: "2026-01-03" }, { start: "2026-01-04", end: "2026-01-05" }])).toEqual([{ start: "2026-01-01", end: "2026-01-05", days: 5 }]);
    expect(periodsOf([{ start: "2026-01-01", end: "2026-01-03" }, { start: "2026-01-05", end: "2026-01-06" }])).toEqual([{ start: "2026-01-01", end: "2026-01-06", days: 6 }]);
    expect(periodsOf([{ start: "2026-01-02", end: "2026-01-04" }, { start: "2026-01-01", end: "2026-01-03" }])).toEqual([{ start: "2026-01-01", end: "2026-01-04", days: 4 }]);
    expect(periodsOf([{ start: "2026-01-01", end: "2026-01-03" }, { start: "2026-01-06", end: "2026-01-07" }])).toHaveLength(2);
  });
});

describe("temperature shift", () => {
  const temps = (values: (number | null)[]) => new Map(values.flatMap((v, i) => (v == null ? [] : [[addDays("2026-01-01", i), v] as const])));
  it("finds three readings over the six before, the third 0.2 °C over their highest", () => {
    expect(temperatureShift(temps([36.0, 36.0, 36.05, 35.95, 36.0, 36.02, 36.1, 36.15, 36.3]), "2026-01-01", "2026-01-20")).toBe("2026-01-07");
  });
  it("needs the third high enough, every reading present and the three inside the window", () => {
    expect(temperatureShift(temps([36.0, 36.0, 36.05, 35.95, 36.0, 36.02, 36.1, 36.15, 36.2]), "2026-01-01", "2026-01-20")).toBeNull();
    expect(temperatureShift(temps([36.0, 36.0, null, 35.95, 36.0, 36.02, 36.1, 36.15, 36.3]), "2026-01-01", "2026-01-20")).toBeNull();
    expect(temperatureShift(temps([36.0, 36.0, 36.05, 35.95, 36.0, 36.02, 36.1, 36.15, 36.3]), "2026-01-01", "2026-01-08")).toBeNull();
  });
});

describe("cycles", () => {
  it("measures regular cycles, predicts the next and counts ovulation back 13 days", () => {
    const h = cycleHistory(fivePeriods(REGULAR), NONE, "2026-04-05");
    expect(h.cycles.map((c) => [c.start, c.length, c.counted])).toEqual([
      ["2026-01-01", 28, true],
      ["2026-01-29", 28, true],
      ["2026-02-26", 28, true],
      ["2026-03-26", null, false],
    ]);
    expect(h.stats).toEqual({ n: 3, median: 28, p25: 28, p75: 28, periodMedian: 5 });
    expect(h.prediction).toEqual({ day: "2026-04-23", early: "2026-04-23", late: "2026-04-23" });
    expect(h.luteal).toEqual({ days: 13, own: false });
    expect(h.cycles[0].ovulation).toEqual({ day: "2026-01-16", low: "2026-01-14", high: "2026-01-18", from: "counted" });
    expect(h.cycles[3].ovulation).toMatchObject({ day: "2026-04-10", from: "counted" });
  });

  it("places ovulation the day after a positive LH test, and learns the person's own luteal length", () => {
    const one = cycleHistory(fivePeriods(REGULAR), { ...NONE, lhPositive: ["2026-01-14"] }, "2026-04-05");
    expect(one.cycles[0].ovulation).toEqual({ day: "2026-01-15", low: "2026-01-14", high: "2026-01-16", from: "lh" });
    expect(one.luteal.own).toBe(false);
    const three = cycleHistory(fivePeriods(REGULAR), { ...NONE, lhPositive: ["2026-01-16", "2026-02-13", "2026-03-13"] }, "2026-04-05");
    expect(three.luteal).toEqual({ days: 12, own: true });
    expect(three.cycles[3].ovulation).toMatchObject({ day: "2026-04-11", from: "counted" });
  });

  it("places ovulation the day before a temperature shift", () => {
    const temps = new Map<string, number>();
    for (let i = 0; i < 28; i++) temps.set(addDays("2026-01-01", i), i < 15 ? 36.0 : 36.35);
    const h = cycleHistory(fivePeriods(REGULAR), { ...NONE, temps }, "2026-04-05");
    expect(h.cycles[0].shift).toBe("2026-01-16");
    expect(h.cycles[0].ovulation).toEqual({ day: "2026-01-15", low: "2026-01-14", high: "2026-01-16", from: "temperature" });
  });

  it("leaves cycles under 15 or over 60 days out and predicts nothing under three cycles", () => {
    const h = cycleHistory(fivePeriods(["2026-01-01", "2026-01-11", "2026-03-30"]), NONE, "2026-04-05");
    expect(h.cycles.map((c) => [c.length, c.counted, c.ovulation])).toEqual([
      [10, false, null],
      [78, false, null],
      [null, false, null],
    ]);
    expect(h.stats).toBeNull();
    expect(h.prediction).toBeNull();
    expect(cycleHistory(fivePeriods(REGULAR.slice(0, 3)), NONE, "2026-03-01").prediction).toBeNull();
  });
});

describe("phases", () => {
  const h = cycleHistory(fivePeriods(REGULAR), NONE, "2026-04-05");
  it("names each day of a cycle", () => {
    const c = h.cycles[0];
    expect(["2026-01-03", "2026-01-10", "2026-01-14", "2026-01-18", "2026-01-19", "2026-01-28"].map((d) => phaseOf(c, d))).toEqual(["menstrual", "follicular", "ovulation", "ovulation", "luteal", "luteal"]);
  });
  it("says nothing past the period without an estimate, or 60 days on", () => {
    const short = cycleHistory(fivePeriods(["2026-01-01"]), NONE, "2026-04-05").cycles[0];
    expect([phaseOf(short, "2026-01-02"), phaseOf(short, "2026-01-10"), phaseOf(short, "2026-03-02")]).toEqual(["menstrual", null, null]);
  });
  it("finds the cycle a day falls in", () => {
    expect(cycleOn(h.cycles, "2025-12-31")).toBeNull();
    expect(cycleOn(h.cycles, "2026-02-25")?.start).toBe("2026-01-29");
    expect(cycleOn(h.cycles, "2026-04-05")?.start).toBe("2026-03-26");
  });
});
