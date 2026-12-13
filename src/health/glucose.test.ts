import { describe, expect, it } from "vitest";
import { mapGlucose, type BloodGlucoseRecord } from "./import";

const TZ = "Asia/Bangkok";
const rec = (over: Partial<BloodGlucoseRecord> & { mgdl?: number } = {}): BloodGlucoseRecord =>
  ({
    recordType: "BloodGlucose",
    time: "2026-11-01T23:30:00Z",
    level: { inMilligramsPerDeciliter: over.mgdl ?? 101.37, inMillimolesPerLiter: (over.mgdl ?? 101.37) / 18.016 },
    specimenSource: 2,
    mealType: 1,
    relationToMeal: 3,
    metadata: { id: "g-1", dataOrigin: "com.example.meter" },
    ...over,
  }) as BloodGlucoseRecord;

describe("mapGlucose", () => {
  it("keeps each reading on its local day with Health Connect's names", () => {
    expect(mapGlucose([rec()], TZ)).toEqual([
      { id: "g-1", ts: Date.parse("2026-11-01T23:30:00Z") / 1000, day: "2026-11-02", mgdl: 101.4, specimenSource: "CAPILLARY_BLOOD", mealType: "BREAKFAST", relationToMeal: "BEFORE_MEAL", sourceApplication: "com.example.meter" },
    ]);
  });

  it("drops bad data, names unknowns null, sorts by time and keeps an id without Health Connect's", () => {
    const rows = mapGlucose(
      [
        rec({ time: "2026-11-02T01:00:00Z", specimenSource: 0, mealType: 0, relationToMeal: 0, metadata: { dataOrigin: "com.example.cgm" } as never }),
        rec({ mgdl: 0 }),
        rec({ mgdl: 1200 }),
        rec({ time: "not a time" }),
        rec({ time: "2026-11-01T22:00:00Z", metadata: { id: "g-0", dataOrigin: "com.example.meter" } as never }),
      ],
      TZ,
    );
    expect(rows.map((r) => r.id)).toEqual(["g-0", `glucose_${Date.parse("2026-11-02T01:00:00Z") / 1000}_1014_com.example.cgm`]);
    expect(rows[1]).toMatchObject({ specimenSource: null, mealType: null, relationToMeal: null });
  });
});
