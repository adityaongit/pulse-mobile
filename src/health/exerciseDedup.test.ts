import { describe, expect, it, vi } from "vitest";
import { finish } from "@/lib/yield";
import app from "../../app.json";
import { PULSE_PACKAGE, uniqueExercises } from "./exerciseDedup";

const record = (id: string, source = "com.fitbit", start = 0, end = 1800, type = 8, title?: string) => ({
  metadata: { id, dataOrigin: source },
  startTime: new Date(start * 1000).toISOString(),
  endTime: new Date(end * 1000).toISOString(),
  exerciseType: type,
  title,
});
const ids = (records: ReturnType<typeof record>[]) => finish(uniqueExercises(records)).map((r) => r.metadata.id);

describe("cross-source exercise duplicates", () => {
  it("reads Pulse's package name from app.json", () => {
    expect(PULSE_PACKAGE).toBe(app.expo.android.package);
  });

  it("prefers EXPO_PUBLIC_ANDROID_PACKAGE when set", async () => {
    try {
      vi.stubEnv("EXPO_PUBLIC_ANDROID_PACKAGE", "  com.example.pulse  ");
      vi.resetModules();
      const mod = await import("./exerciseDedup");
      expect(mod.PULSE_PACKAGE).toBe("com.example.pulse");
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it("keeps one near-identical session, preferring a supplied title regardless of read order", () => {
    const a = record("a");
    const b = record("b", "com.samsung", 15, 1810, 8, "Morning ride");
    expect(ids([a, b])).toEqual(["b"]);
    expect(ids([b, a])).toEqual(["b"]);
  });

  it("keeps a workout recorded in Pulse over a longer, titled copy of it from another app", () => {
    // Recorded in Pulse 18:00-18:45 as weightlifting; Hevy logs the same session 18:05-19:00 with a name.
    const pulse = record("pulse", PULSE_PACKAGE, 0, 2700, 81, "Strength");
    const hevy = record("hevy", "com.hevy", 300, 3600, 70, "Push day");
    expect(ids([hevy, pulse])).toEqual(["pulse"]);
    expect(ids([pulse, hevy])).toEqual(["pulse"]);
  });

  it("keeps the longer copy when a short titled session sits inside a long untitled one", () => {
    // A 20-minute titled session inside an untitled 70-minute ride (ratio 0.29, overlap 100%) is a copy, and the day
    // must keep the 70 minutes.
    const long = record("long", "com.fitbit", 0, 4200, 8);
    const short = record("short", "com.strava", 1200, 2400, 8, "Morning ride");
    expect(ids([short, long])).toEqual(["long"]);
  });

  it("preserves sessions from one source, unknown sources, different sports and partial overlaps", () => {
    for (const b of [record("b"), record("b", ""), record("b", "com.samsung", 0, 1800, 56), record("b", "com.samsung", 900, 2700)]) {
      expect(ids([record("a"), b])).toHaveLength(2);
    }
  });

  it("does not collapse a short workout inside a longer one or adjacent sessions", () => {
    expect(ids([record("a"), record("b", "com.samsung", 60, 300)])).toHaveLength(2);
    expect(ids([record("a"), record("b", "com.samsung", 1800, 3600)])).toHaveLength(2);
  });

  it("collapses a copy whose window another app rounded differently, and keeps a much shorter session", () => {
    const watch = { ...record("watch", "com.fitbit", 240, 2040), metadata: { id: "watch", dataOrigin: "com.fitbit", device: { manufacturer: "Fitbit", model: "Air", type: 1 } } };
    expect(ids([record("phone"), watch])).toEqual(["phone"]);
    // One app trims the first and last four minutes of an hour-long ride the other app records in full.
    expect(ids([record("ride", "com.fitbit", 0, 3600), record("copy", "com.strava", 240, 3600)])).toHaveLength(1);
    // A manual Health app log rounds its start and end: 18:00-19:00 against Hevy's 18:08-19:12 is one session.
    expect(ids([record("manual", "com.google.android.apps.fitness", 0, 3600, 81), record("hevy", "com.hevy", 480, 4320, 70)])).toHaveLength(1);
    // A four-minute session inside a half-hour one is not its copy, and neither are two sessions on the same app and device.
    expect(ids([record("long", "com.fitbit", 0, 3600), record("short", "com.samsung", 60, 300)])).toHaveLength(2);
    expect(ids([record("a"), record("b", "com.fitbit", 240, 2040)])).toHaveLength(2);
  });

  it("merges equivalent sport codes and a generic other workout", () => {
    expect(ids([record("run", "com.fitbit", 0, 1800, 56), record("treadmill", "com.samsung", 60, 1800, 57)])).toHaveLength(1);
    expect(ids([record("bike", "com.fitbit", 0, 1800, 8), record("stationary", "com.samsung", 0, 1800, 9)])).toHaveLength(1);
    expect(ids([record("generic", "com.fitbit", 0, 1800, 0), record("run2", "com.samsung", 0, 1800, 56)])).toHaveLength(1);
    // A different sport is still a different session even at the same window.
    expect(ids([record("run3", "com.fitbit", 0, 1800, 56), record("bike2", "com.samsung", 0, 1800, 8)])).toHaveLength(2);
  });

  it("merges a strength session whatever the two apps call it, but not two unknown sports", () => {
    // Health app says weightlifting (81), Hevy says strength training (70), or names a lift. All one session.
    expect(ids([record("health", "com.google.android.apps.fitness", 0, 2700, 81), record("hevy", "com.hevy", 60, 2700, 70)])).toHaveLength(1);
    expect(ids([record("health2", "com.google.android.apps.fitness", 0, 2700, 70), record("bench", "com.hevy", 60, 2700, 6)])).toHaveLength(1);
    // Two codes the map does not know must stay separate: `undefined === undefined` is not a match.
    expect(ids([record("breath", "com.google.android.apps.fitness", 0, 2700, 33), record("surf", "com.hevy", 60, 2700, 72)])).toHaveLength(2);
  });

  it("merges a manually logged strength session with the app's copy when their windows differ", () => {
    // Google Health's manual log says weightlifting 18:00-18:45; Hevy ran 18:10-19:10. The two overlap for 35 minutes.
    expect(ids([record("health", "com.google.android.apps.fitness", 0, 2700, 81), record("hevy", "com.hevy", 600, 4200, 70)])).toHaveLength(1);
    // A half-hour manual entry against a full-hour app session is still one workout.
    expect(ids([record("health2", "com.google.android.apps.fitness", 0, 1800, 81), record("lyfta", "com.lyfta", 120, 3600, 6)])).toHaveLength(1);
    // Two sessions that only clip each other are still two sessions.
    expect(ids([record("morning", "com.google.android.apps.fitness", 0, 1800, 81), record("evening", "com.hevy", 900, 2700, 70)])).toHaveLength(2);
  });
});
