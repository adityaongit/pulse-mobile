import { describe, expect, it } from "vitest";
import { factorState, factorTitle, ON_TRACK_YEARS } from "./factor";

describe("factorState", () => {
  it("splits at ±ON_TRACK_YEARS, younger is outperforming", () => {
    expect(factorState(-ON_TRACK_YEARS)).toBe("outperforming");
    expect(factorState(-0.29)).toBe("on_track");
    expect(factorState(0)).toBe("on_track");
    expect(factorState(0.29)).toBe("on_track");
    expect(factorState(ON_TRACK_YEARS)).toBe("underperforming");
  });

  it("titles the factor by where it stands", () => {
    expect(factorTitle(-1.1)).toBe("Outperforming");
    expect(factorTitle(0.8)).toBe("Room to improve");
    expect(factorTitle(0)).toBe("On track");
  });
});
