import { describe, expect, it } from "vitest";
import { bmiOf, homaIr, metabolicIndices, metsIr, METS_IR_TOP_QUARTILE, TG_HDL_CUTOFF, tgHdl, tyg, TYG_CUTOFF } from "./metabolic";

describe("metabolic indices", () => {
  it("computes each formula as published", () => {
    // ln(150 × 100 / 2) = ln 7500
    expect(tyg(150, 100)).toBeCloseTo(8.9227, 4);
    // 4.68 on the ln(TG × FPG)/2 scale: TG × FPG = e^9.36, so on ln(TG × FPG / 2) it is 9.36 − ln 2.
    expect(TYG_CUTOFF).toBeCloseTo(8.6669, 4);
    expect(tyg(Math.sqrt(Math.exp(9.36)), Math.sqrt(Math.exp(9.36)))).toBeCloseTo(TYG_CUTOFF, 10);
    expect(tgHdl(150, 50)).toBe(TG_HDL_CUTOFF);
    // 10 µU/mL × 5.55 mmol/L / 22.5; the model's reference person (5 µU/mL, 4.5 mmol/L) is 1.
    expect(homaIr(10, 100)).toBeCloseTo(2.4669, 4);
    expect(homaIr(5, 4.5 * 18.016)).toBeCloseTo(1, 10);
    // ln(2 × 90 + 150) × 25 / ln 50
    expect(metsIr(90, 150, 25, 50)).toBeCloseTo(37.0594, 4);
    expect(METS_IR_TOP_QUARTILE).toBe(50.39);
    expect(bmiOf(81, 180)).toBeCloseTo(25, 10);
  });

  it("gives every index from a complete fasting panel, with its cut-off", () => {
    const got = metabolicIndices({ glucose: 100, triglycerides: 200, hdl: 40, insulin: 12 }, true, 32);
    expect(got.map((r) => [r.key, r.value != null, r.above])).toEqual([
      ["tyg", true, true],
      ["tgHdl", true, true],
      ["homaIr", true, null],
      ["metsIr", true, true],
    ]);
  });

  it("says what is missing rather than inventing a value", () => {
    const got = Object.fromEntries(metabolicIndices({ glucose: 92, triglycerides: 90 }, true, null).map((r) => [r.key, r]));
    expect(got.tyg.value).toBeCloseTo(Math.log((90 * 92) / 2), 10);
    expect(got.tyg.above).toBe(false);
    expect(got.tgHdl).toMatchObject({ value: null, missing: ["hdl"], need: null });
    expect(got.homaIr).toMatchObject({ value: null, missing: ["insulin"] });
    expect(got.metsIr).toMatchObject({ value: null, missing: ["hdl"] });
    const noBmi = metabolicIndices({ glucose: 92, triglycerides: 90, hdl: 55 }, true, null).find((r) => r.key === "metsIr");
    expect(noBmi).toMatchObject({ value: null, missing: [], need: "bmi" });
  });

  it("wants a panel marked fasting", () => {
    for (const fasting of [false, null]) {
      for (const r of metabolicIndices({ glucose: 92, triglycerides: 90, hdl: 55, insulin: 6 }, fasting, 24)) expect(r).toMatchObject({ value: null, need: "fasting" });
    }
  });
});
