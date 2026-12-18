import { describe, expect, it } from "vitest";
import { fold, searchEntries, type SearchEntry } from "./search";

const e = (id: string, label: string, aliases: string[] = [], en = label): SearchEntry => ({ id, label, en, aliases, group: "scores", href: `/${id}`, day: false });

// Metrics first, then pages, then help: the catalogue's order.
const ENTRIES = [
  e("hrv", "Heart rate variability", ["hrv"]),
  e("rhr", "Resting heart rate", ["rhr", "resting hr"]),
  e("sleep", "Sleep performance", ["sleep score"]),
  e("vo2max", "VO2 max", ["vo2"]),
  e("steps", "Steps"),
  e("recovery", "Recovery", ["readiness"]),
  e("strain", "Strain"),
  e("how-training-readiness", "Training Readiness"),
];
const ids = (q: string, entries: SearchEntry[] = ENTRIES) => searchEntries(entries, q).map((x) => x.id);

describe("searchEntries", () => {
  it("finds abbreviations", () => {
    expect(ids("vo2")[0]).toBe("vo2max");
    expect(ids("rhr")[0]).toBe("rhr");
    expect(ids("resting hr")[0]).toBe("rhr");
    expect(ids("HRV")[0]).toBe("hrv");
  });
  it("finds the app's name from another app's name", () => {
    expect(ids("sleep score")[0]).toBe("sleep");
  });
  it("puts an exact alias before a word match", () => {
    expect(ids("readiness")).toEqual(["recovery", "how-training-readiness"]);
  });
  it("folds accents", () => {
    expect(fold("Zmienność Łódź")).toBe("zmiennosc lodz");
    expect(fold("Straße")).toBe("strasse");
    const pl = [e("hrv", "Zmienność rytmu serca", [], "Heart rate variability")];
    expect(ids("zmiennosc", pl)).toEqual(["hrv"]);
    const ru = [e("weight", "Твёрдость", [], "Firmness")];
    expect(ids("твердость", ru)).toEqual(["weight"]);
  });
  it("matches inside a German compound", () => {
    const de = [e("hrv", "Herzfrequenzvariabilität", [], "Heart rate variability"), e("steps", "Schritte", [], "Steps")];
    expect(ids("frequenz", de)).toEqual(["hrv"]);
  });
  it("takes only prefixes for one letter", () => {
    expect(ids("s")).toEqual(["sleep", "steps", "strain"]);
  });
  it("returns nothing for no match or no query", () => {
    expect(ids("zzqx")).toEqual([]);
    expect(ids("  ")).toEqual([]);
  });
});
