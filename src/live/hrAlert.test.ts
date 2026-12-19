import { describe, expect, it } from "vitest";
import { alertBand } from "./hrAlert";

describe("heart-rate alert band (#108)", () => {
  it("runs from the zone's lower bound to just under the next zone, Zone 5 to max HR", () => {
    // 190 max: zones from 95, 114, 133, 152, 171.
    expect(alertBand(2, 190)).toEqual({ low: 114, high: 132 });
    expect(alertBand(5, 190)).toEqual({ low: 171, high: 190 });
    expect(alertBand(1, 190, [100, 120, 140, 160, 175])).toEqual({ low: 100, high: 119 });
  });
});
