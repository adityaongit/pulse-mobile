import { describe, expect, it } from "vitest";
import { rangeMv, ROW_S, stripPaths } from "./ecgGeometry";

describe("ECG strip", () => {
  it("keeps at least −1 to 1.5 mV and at most ±3 mV", () => {
    expect(rangeMv(Int16Array.from([0, 100, -100]), 1000)).toEqual([-1, 1.5]);
    expect(rangeMv(Int16Array.from([-2000, 2500]), 1000)).toEqual([-2, 2.5]);
    expect(rangeMv(Int16Array.from([-9000, 9000]), 1000)).toEqual([-3, 3]);
  });

  it("draws 5-second rows, each column through its lowest and highest sample", () => {
    const hz = 4;
    const samples = Int16Array.from({ length: hz * ROW_S * 2 + 2 }, (_, i) => (i % 4 === 1 ? 1000 : 0));
    const paths = stripPaths(samples, hz, 1000, 10, 1.5, 10);
    expect(paths).toHaveLength(3);
    // 20 samples over 10 columns: 2 samples a column; a column holding the 1 mV spike reaches y = (1.5 − 1) × 10.
    expect(paths[0].startsWith("M0,5.0L0,15.0")).toBe(true);
    expect(paths[0].match(/M|L/g)).toHaveLength(20);
    // The last row holds 2 samples: one column.
    expect(paths[2]).toBe("M0,5.0L0,15.0");
  });
});
