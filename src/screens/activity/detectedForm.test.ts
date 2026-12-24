import { describe, expect, it } from "vitest";
import { detectedForm, detectedHref, editedWindow, parseDetected, type Detected } from "./detectedForm";

const TZ = "Asia/Kolkata";
const at = (s: string) => Date.parse(`${s}+05:30`);
const d: Detected = { kind: "walk", start: at("2026-12-20T18:00:15"), end: at("2026-12-20T18:29:50"), avgHr: 118 };
const NOW = at("2026-12-20T20:00:00");

describe("the detected-activity form (#164)", () => {
  it("round-trips through its link, and refuses a broken one", () => {
    const q = Object.fromEntries(new URLSearchParams(detectedHref(d).split("?")[1]));
    expect(parseDetected(q)).toEqual(d);
    expect(parseDetected({ ...q, kind: "swim" })).toBeNull();
    expect(parseDetected({ ...q, end: q.start })).toBeNull();
    expect(parseDetected({})).toBeNull();
  });
  it("keeps the detected times to the second when nothing is edited", () => {
    const f = detectedForm(d, TZ);
    expect(f).toEqual({ at: "2026-12-20T18:00", minutes: "30" });
    expect(editedWindow(d, f, TZ, NOW)).toEqual({ start: d.start, end: d.end });
  });
  it("saves an edited start and length", () => {
    expect(editedWindow(d, { at: "2026-12-20T17:50", minutes: "45" }, TZ, NOW)).toEqual({ start: at("2026-12-20T17:50:00"), end: at("2026-12-20T18:35:00") });
  });
  it("refuses no length, an endless one, and an end after now", () => {
    for (const minutes of ["", "0", "abc", "1441"]) expect(editedWindow(d, { at: "2026-12-20T18:00", minutes }, TZ, NOW)).toBe("duration");
    expect(editedWindow(d, { at: "2026-12-20T19:50", minutes: "20" }, TZ, NOW)).toBe("future");
  });
});
