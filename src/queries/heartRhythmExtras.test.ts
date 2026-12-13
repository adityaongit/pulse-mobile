import { describe, expect, it } from "vitest";
import { openMemoryStore } from "@/data/memory";
import type { Profile } from "@/data/types";
import { localMidnight } from "@/lib/time";
import type { QueryCtx } from "./ctx";
import { getEcgDetail, getIrnNotices } from "./heartRhythmExtras";

const TZ = "Asia/Bangkok";
const profile: Profile = { birthDate: "1990-01-01", sex: "male", maxHr: null, heightCm: 175, timeZone: TZ };

describe("heart rhythm extras", () => {
  it("gives an ECG's kept trace and the day before's journal, and nothing for an unknown id", async () => {
    const store = openMemoryStore();
    const ts = localMidnight("2026-12-01", TZ) + 9 * 3600;
    await store.upsertHealthRecords([
      { id: "ecg:a", kind: "ecg", ts, day: "2026-12-01", data: { result: "NORMAL_SINUS_RHYTHM", avgBpm: 66, hz: 250, scale: 1000, lead: 1, waveform: "AAABAA==" } },
      { id: "ecg:b", kind: "ecg", ts: ts + 60, day: "2026-12-01", data: { result: "INCONCLUSIVE", avgBpm: null } },
      { id: "irn:n", kind: "irn", ts: ts - 3600, day: "2026-12-01", data: { alertWindows: [{ start: ts - 3600, end: ts - 3000, beats: [{ t: ts - 3590, bpm: 88 }, { t: ts - 3500, bpm: 131 }] }, { start: ts - 2000, end: ts - 1500, beats: [] }], endTs: ts - 1500 } },
    ]);
    await store.setJournal({ day: "2026-11-30", tag: "alcohol", value: 1 });
    await store.setJournal({ day: "2026-11-30", tag: "caffeine", value: 0 });
    const ctx: QueryCtx = { store, profile, timeZone: TZ, today: "2026-12-01", now: ts + 3600, sync: { lastSyncTs: null, firstDay: null, lastError: null } };
    const a = (await getEcgDetail(ctx, "ecg:a"))!;
    expect(a.trace).toEqual({ waveform: "AAABAA==", hz: 250, scale: 1000 });
    expect(a.context).toMatchObject({ recovery: null, restingHr: null, hrvVsUsual: null });
    expect(a.context.tags).toHaveLength(1);
    expect((await getEcgDetail(ctx, "ecg:b"))!.trace).toBeNull();
    expect(await getEcgDetail(ctx, "nope")).toBeNull();
    const [n] = await getIrnNotices(ctx);
    expect(n.windows.map((w) => [w.minBpm, w.maxBpm, w.bpm.length])).toEqual([
      [88, 131, 2],
      [null, null, 0],
    ]);
    expect(n.endTs).toBe(ts - 1500);
  });
});
