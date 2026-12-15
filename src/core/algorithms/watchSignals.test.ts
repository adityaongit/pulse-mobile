import { describe, expect, it } from "vitest";
import { mulberry32 } from "./journalImpact";
import { MODELS, scoreOf, signalChange, signalThird, watchValues, type ModelKey, type Values, type WatchDay } from "./watchSignals";

/** `n` days around the given values, each swinging by its `swing` a day: up on even days, down on odd ones. */
const days = (n: number, v: Partial<WatchDay> = {}, swing: Partial<WatchDay> = {}): WatchDay[] =>
  Array.from({ length: n }, (_, i) => {
    const s = i % 2 ? -1 : 1;
    return {
      rhr: (v.rhr ?? 58) + s * (swing.rhr ?? 2),
      hrv: (v.hrv ?? 36) + s * (swing.hrv ?? 5),
      steps: (v.steps ?? 8000) + s * (swing.steps ?? 2500),
      bedH: (v.bedH ?? 7.5) + s * (swing.bedH ?? 0.8),
    };
  });

describe("watchValues", () => {
  it("averages a stretch in the formulas' units", () => {
    const v = watchValues([
      { rhr: 60, hrv: 30, steps: 4000, bedH: 7 },
      { rhr: 64, hrv: 50, steps: 10000, bedH: 9 },
    ]);
    expect(v).toEqual({ rhr: 62, lnHrv: Math.log(40), kSteps: 7, bedH: 8, bedSdH: Math.SQRT2 });
    expect(watchValues([{ rhr: 60, hrv: 30, steps: 4000, bedH: 7 }]).bedSdH).toBe(0);
  });
});

describe("the fitted formulas", () => {
  // Three made-up people; the expected scores were worked out by hand from the published table.
  const people: [Values, Record<ModelKey, number>][] = [
    [
      { age: 35, female: 1, rhr: 58, lnHrv: Math.log(45), kSteps: 9.5, bedH: 7.6, bedSdH: 0.9, bmi: 22, lnGlucose: Math.log(85), lnTg: Math.log(70), lnHdl: Math.log(70) },
      { bp: -3.27767, irWatch: 0.13545, irWeight: -0.11676, irLabs: -0.02802 },
    ],
    [
      { age: 52, female: 0, rhr: 70, lnHrv: Math.log(28), kSteps: 6, bedH: 7, bedSdH: 1.4, bmi: 30, lnGlucose: Math.log(102), lnTg: Math.log(150), lnHdl: Math.log(42) },
      { bp: -1.0539, irWatch: 0.9255, irWeight: 0.92534, irLabs: 1.20867 },
    ],
    [
      { age: 68, female: 1, rhr: 66, lnHrv: Math.log(20), kSteps: 4, bedH: 7.9, bedSdH: 1.1, bmi: 27, lnGlucose: Math.log(96), lnTg: Math.log(110), lnHdl: Math.log(60) },
      { bp: -0.22029, irWatch: 0.78791, irWeight: 0.63991, irLabs: 0.72191 },
    ],
  ];

  it("score three made-up people as worked out by hand", () => {
    for (const [x, want] of people) for (const key of Object.keys(want) as ModelKey[]) expect(scoreOf(MODELS[key], x), key).toBeCloseTo(want[key], 4);
  });

  it("place them in the study's thirds", () => {
    expect(people.map(([x]) => signalThird(MODELS.bp, x))).toEqual([{ third: 0, per100: 5 }, { third: 2, per100: 35 }, { third: 2, per100: 35 }]);
    expect(people.map(([x]) => signalThird(MODELS.irWeight, x).third)).toEqual([0, 2, 1]);
  });

  it("point the way the studies do, with thirds that rise", () => {
    for (const [key, m] of Object.entries(MODELS)) {
      expect(m.coef.rhr, key).toBeGreaterThan(0);
      expect(m.coef.kSteps, key).toBeLessThan(0);
      expect(m.cuts[0], key).toBeLessThan(m.cuts[1]);
      expect([...m.per100].sort((a, b) => a - b), key).toEqual(m.per100);
    }
    expect(MODELS.bp.coef.lnHrv).toBeLessThan(0);
    expect(MODELS.bp.coef.bedSdH).toBeGreaterThan(0);
  });

  it("a missing input gives no number rather than a wrong one", () => {
    expect(scoreOf(MODELS.bp, { age: 40, female: 0 })).toBeNaN();
  });
});

describe("signalChange", () => {
  const usual = days(90);

  it("calls a month like the others the same", () => {
    const c = signalChange("bp", MODELS.bp, days(30), usual, null);
    expect(c.level).toBe("same");
    expect(c.change).toBeCloseTo(0, 2);
    expect(signalChange("ir", MODELS.irWatch, days(30), usual, null).level).toBe("same");
  });

  it("calls fewer steps, a faster resting heart rate and a lower HRV higher, the strongest input first", () => {
    const now = days(30, { steps: 6100, rhr: 61, hrv: 32 });
    const bp = signalChange("bp", MODELS.bp, now, usual, null);
    expect(bp.level).toBe("higher");
    // −1.9 × −0.05443 + 3 × 0.02952 + ln(32/36) × −0.32636 = 0.2304: a quarter more odds.
    expect(bp.change).toBeCloseTo(0.259, 2);
    expect(bp.parts.slice(0, 3).map((p) => p.feature)).toEqual(["kSteps", "rhr", "lnHrv"]);
    expect(bp.parts[0]).toMatchObject({ now: 6.1, before: 8 });
    expect(bp.parts[0].effect).toBeCloseTo(0.1034, 4);

    const ir = signalChange("ir", MODELS.irWatch, now, usual, null);
    expect(ir.level).toBe("higher");
    expect(ir.change).toBeCloseTo(0.192, 2);
    // HRV isn't in the insulin formula.
    expect(ir.parts.map((p) => p.feature)).toEqual(["kSteps", "rhr", "bedH"]);
  });

  it("calls the same change the other way lower", () => {
    const now = days(30, { steps: 6100, rhr: 61, hrv: 32 });
    const up = signalChange("bp", MODELS.bp, now, usual, null);
    const down = signalChange("bp", MODELS.bp, usual, now, null);
    expect(down.level).toBe("lower");
    expect((1 + up.change) * (1 + down.change)).toBeCloseTo(1, 10);
  });

  it("leaves a small change alone, however steady the days: a quarter for blood pressure, 15 % for insulin resistance", () => {
    const flat = { rhr: 0, hrv: 0, steps: 0, bedH: 0 };
    const at = (steps: number) => [signalChange("bp", MODELS.bp, days(30, { steps }, flat), days(90, {}, flat), null), signalChange("ir", MODELS.irWatch, days(30, { steps }, flat), days(90, {}, flat), null)];
    expect(at(5300).map((c) => [c.level, expect.closeTo(c.change, 2)])).toEqual([["same", 0.158], ["same", 0.141]]);
    expect(at(4500).map((c) => [c.level, expect.closeTo(c.change, 2)])).toEqual([["same", 0.21], ["higher", 0.186]]);
    expect(at(3700).map((c) => c.level)).toEqual(["higher", "higher"]);
  });

  it("is as sure of a change as resampling the days says, from every input and both stretches", () => {
    const next = mulberry32(7);
    // Every input scatters about as much as the others do in the score, so one left out would show.
    const stretch = () => Array.from({ length: 40 }, (): WatchDay => ({ rhr: 45 + 26 * next(), hrv: next() < 0.2 ? 100 : 20, steps: 1000 + 14000 * next(), bedH: 4.5 + 6 * next() }));
    const [now, before] = [stretch(), stretch()];
    const score = (d: WatchDay[]) => scoreOf(MODELS.bp, { ...watchValues(d), age: 0, female: 0 });
    const again = (d: WatchDay[]) => d.map(() => d[Math.floor(next() * d.length)]);
    const diffs = Array.from({ length: 2000 }, () => score(again(now)) - score(again(before)));
    const middle = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    const error = Math.sqrt(diffs.reduce((a, b) => a + (b - middle) ** 2, 0) / (diffs.length - 1));
    // The month with a faster resting heart rate, the same on every day: it moves the score and leaves the scatter alone.
    const movedBy = (errors: number) => {
      const bpm = (errors * error - (score(now) - score(before))) / MODELS.bp.coef.rhr!;
      return signalChange("bp", MODELS.bp, now.map((d) => ({ ...d, rhr: d.rhr + bpm })), before, null).level;
    };
    expect([movedBy(2.8), movedBy(3.2)]).toEqual(["same", "higher"]);
  });

  it("leaves a large change alone when the days scatter too much to be sure of it", () => {
    const steady = signalChange("bp", MODELS.bp, days(16, { steps: 3500 }), usual, null);
    const wild = signalChange("bp", MODELS.bp, days(16, { steps: 3500 }, { rhr: 30, steps: 0 }), usual, null);
    expect(steady.level).toBe("higher");
    expect(wild.change).toBeCloseTo(steady.change, 10);
    expect(wild.level).toBe("same");
  });

  it("counts weight only in a formula that takes it", () => {
    const bmi = { now: 30, before: 26 };
    const c = signalChange("ir", MODELS.irWeight, days(30), usual, bmi);
    expect(c.level).toBe("higher");
    expect(c.parts[0]).toEqual({ feature: "bmi", now: 30, before: 26, effect: expect.closeTo(0.1806, 4) });
    expect(signalChange("bp", MODELS.bp, days(30), usual, bmi).parts.some((p) => p.feature === "bmi")).toBe(false);
  });
});
