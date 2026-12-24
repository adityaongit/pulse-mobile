import { describe, expect, it } from "vitest";
import type { LoggedEntryRow } from "@/data/store";
import { MOOD_TAG, moodEntries } from "./mood";

const mood = (day: string, ts: number, valence: string | null): LoggedEntryRow => ({ id: `${day}${ts}`, type: "moods", ts, day, data: { moods: ["CALM"], valence }, createdAt: 0, source: "pulse" });

describe("mood as a journal behaviour (#151)", () => {
  it("answers yes for a pleasant last mood, no for any other, nothing without a valence", () => {
    const out = moodEntries([
      mood("2026-10-01", 2, "PLEASANT"),
      mood("2026-10-01", 1, "UNPLEASANT"),
      mood("2026-10-02", 1, "BASELINE"),
      mood("2026-10-03", 1, null),
      { ...mood("2026-10-04", 1, "PLEASANT"), type: "symptoms" },
    ]);
    expect(out).toEqual([
      { day: "2026-10-01", tag: MOOD_TAG, value: 1 },
      { day: "2026-10-02", tag: MOOD_TAG, value: 0 },
    ]);
  });
});
