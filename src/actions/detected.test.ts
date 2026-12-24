// Saving and dismissing a detected activity (#98, #164) on the in-memory store, with Health Connect mocked.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DetectedActivity } from "@/core/algorithms/autoWorkout";
import { MemoryStore } from "@/data/memory";
import type { Profile } from "@/data/types";
import { dismissedWindows, withoutDismissed } from "@/queries/detected";
import { recentEntries } from "@/queries/log";
import { collectBackup, parseBackup, restoreRows } from "./backup";
import { dismissDetected, saveDetected } from "./detected";

const fake = vi.hoisted(() => ({
  allowed: true,
  saveExercise: vi.fn(async (_w: { clientRecordId: string }): Promise<string | null> => "hc-1"),
  refresh: vi.fn(async () => {}),
}));
vi.mock("@/health/connect", () => ({ exerciseWriteAllowed: async () => fake.allowed, saveExercise: fake.saveExercise }));
vi.mock("@/state/app", () => ({ dataChanged: () => {}, refresh: fake.refresh }));

const S = 1_766_000_000;
const row = (start: number, end: number): DetectedActivity => ({ start, end, avgHr: 118, maxHr: 130, minutes: 30, kind: "walk", steps: 3000, effort: null });
const item = { start: S * 1000, end: (S + 1800) * 1000 };
const profile = { birthDate: "1990-06-01", timeZone: "UTC" } as Profile;
let store: MemoryStore;
const ctx = () => ({ store, profile, timeZone: "UTC" });
const left = async (rows: DetectedActivity[], s = store) => withoutDismissed(rows, dismissedWindows(await s.loggedEntries(0, 100)));

beforeEach(() => {
  store = new MemoryStore();
  fake.allowed = true;
  fake.saveExercise.mockClear();
  fake.refresh.mockClear();
});

describe("dismissing", () => {
  it("hides the detection, also when a rescore moves its ends, and no other", async () => {
    await dismissDetected(ctx(), item);
    const other = row(S + 7200, S + 9000);
    expect(await left([row(S, S + 1800), other])).toEqual([other]);
    expect(await left([row(S - 60, S + 1500), other])).toEqual([other]);
  });
  it("stays out of the log, and moves with a backup", async () => {
    await dismissDetected(ctx(), item);
    expect(await recentEntries(store, 0)).toEqual([]);
    const next = new MemoryStore();
    await restoreRows(next, parseBackup(JSON.stringify(await collectBackup(store, {}))));
    expect(await left([row(S, S + 1800)], next)).toEqual([]);
  });
});

describe("saving", () => {
  it("writes the edited type and times under the detected start's id", async () => {
    const w = { type: "cycle" as const, start: item.start + 300_000, end: item.end - 300_000 };
    expect(await saveDetected(ctx(), item, w)).toBe("saved");
    expect(fake.saveExercise.mock.calls[0][0]).toMatchObject({ clientRecordId: `detected-${item.start}`, start: w.start, end: w.end, exerciseType: 8 });
    expect(fake.refresh).toHaveBeenCalledOnce();
    // Still inside the detected window: the imported workout drops the detection by itself.
    expect(await left([row(S, S + 1800)])).toHaveLength(1);
  });
  it("dismisses the detection when the session was moved clear of it", async () => {
    await saveDetected(ctx(), item, { type: "walk", start: item.start - 7_200_000, end: item.end - 7_200_000 });
    expect(await left([row(S, S + 1800)])).toEqual([]);
  });
  it("says why it did not save, and dismisses nothing then", async () => {
    const away = { type: "walk" as const, start: item.start - 7_200_000, end: item.end - 7_200_000 };
    fake.allowed = false;
    expect(await saveDetected(ctx(), item, away)).toBe("denied");
    fake.allowed = true;
    fake.saveExercise.mockResolvedValueOnce(null);
    expect(await saveDetected(ctx(), item, away)).toBe("failed");
    fake.saveExercise.mockRejectedValueOnce(new Error("x"));
    expect(await saveDetected(ctx(), item, away)).toBe("failed");
    expect(await left([row(S, S + 1800)])).toHaveLength(1);
  });
});
