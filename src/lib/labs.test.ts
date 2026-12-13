import { describe, expect, it } from "vitest";
import { flagOf, markerOf, MARKERS, normUnit, refFor, toMarkerUnit } from "./labs";

const def = (k: string) => markerOf(k)!;

describe("marker units", () => {
  it("normalises the ways labs print a unit", () => {
    expect(normUnit(" mmol/L ")).toBe("mmol/l");
    expect(normUnit("µmol/L")).toBe(normUnit("μmol/L"));
    expect(normUnit("x10³/µL")).toBe("x10^3/ul");
    expect(normUnit("10^9/L")).toBe("10^9/l");
    expect(normUnit("x109/L")).toBe("x10^9/l");
  });

  it("converts every pair to the catalogue unit", () => {
    expect(toMarkerUnit(def("glucose"), 5.5, "mmol/L")).toBeCloseTo(99.09, 2);
    expect(toMarkerUnit(def("triglycerides"), 1.7, "mmol/L")).toBeCloseTo(150.57, 2);
    expect(toMarkerUnit(def("hdl"), 1.0, "mmol/l")).toBeCloseTo(38.67, 2);
    expect(toMarkerUnit(def("ldl"), 3.36, "mmol/L")).toBeCloseTo(129.93, 2);
    expect(toMarkerUnit(def("hba1c"), 48, "mmol/mol")).toBeCloseTo(6.54, 2);
    expect(toMarkerUnit(def("insulin"), 60, "pmol/L")).toBeCloseTo(10, 10);
    expect(toMarkerUnit(def("insulin"), 8, "µIU/mL")).toBe(8);
    expect(toMarkerUnit(def("crp"), 0.25, "mg/dL")).toBeCloseTo(2.5, 10);
    expect(toMarkerUnit(def("albumin"), 42, "g/L")).toBeCloseTo(4.2, 10);
    expect(toMarkerUnit(def("creatinine"), 88.4, "µmol/L")).toBeCloseTo(1, 10);
    expect(toMarkerUnit(def("alp"), 1.2, "µkat/L")).toBeCloseTo(72, 10);
    expect(toMarkerUnit(def("wbc"), 6500, "/µL")).toBeCloseTo(6.5, 10);
    expect(toMarkerUnit(def("wbc"), 6.5, "10^9/L")).toBe(6.5);
    expect(toMarkerUnit(def("hemoglobin"), 140, "g/L")).toBeCloseTo(14, 10);
    expect(toMarkerUnit(def("vitamin_d"), 75, "nmol/L")).toBeCloseTo(30.05, 2);
    expect(toMarkerUnit(def("testosterone"), 17.3, "nmol/L")).toBeCloseTo(498.9, 1);
    expect(toMarkerUnit(def("uric_acid"), 357, "µmol/L")).toBeCloseTo(6.0, 1);
    expect(toMarkerUnit(def("bun"), 5, "mmol/L")).toBe(14);
    expect(toMarkerUnit(def("egfr"), 95, "mL/min/1.73m²")).toBe(95);
  });

  it("refuses a unit it can't convert instead of guessing", () => {
    expect(toMarkerUnit(def("glucose"), 5.5, "g/L")).toBeNull();
    expect(toMarkerUnit(def("glucose"), Number.NaN, "mg/dL")).toBeNull();
  });

  it("lists each marker once, with its own unit among those it converts", () => {
    expect(new Set(MARKERS.map((m) => m.key)).size).toBe(MARKERS.length);
    for (const m of MARKERS) expect(toMarkerUnit(m, 1, m.unit), m.key).toBe(1);
  });
});

describe("flags", () => {
  it("uses the report's range first, then the guideline", () => {
    const glucose = refFor(def("glucose"), "male");
    expect(flagOf(104, null, glucose)).toBe("high");
    expect(flagOf(99, null, glucose)).toBeNull();
    // Judged as shown: 5.5 mmol/L is 99.09 mg/dL, shown as 99.
    expect(flagOf(99.09, null, glucose, 0)).toBeNull();
    expect(flagOf(99.5, null, glucose, 0)).toBe("high");
    expect(flagOf(5.628, null, markerOf("hba1c")!.ref as never, 1)).toBeNull();
    expect(flagOf(104, { low: 70, high: 110 }, glucose)).toBeNull();
    expect(flagOf(65, { low: 70, high: 110 }, glucose)).toBe("low");
    // A printed upper limit alone doesn't borrow the guideline's lower one.
    expect(flagOf(60, { high: 110 }, glucose)).toBeNull();
  });

  it("picks the limit for the profile's sex", () => {
    expect(refFor(def("hdl"), "female")?.low).toBe(50);
    expect(refFor(def("hdl"), "male")?.low).toBe(40);
    expect(refFor(def("insulin"), "male")).toBeNull();
  });
});
