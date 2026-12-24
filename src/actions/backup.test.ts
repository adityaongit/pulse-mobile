import { describe, expect, it } from "vitest";
import { MemoryStore } from "@/data/memory";
import type { RecordedWorkout } from "@/live/workout";
import { collectBackup, parseBackup, restoreRows } from "./backup";

const PROFILE = { birthDate: "1990-01-01", sex: "female" as const, maxHr: null, heightCm: 170, timeZone: "Europe/Budapest", name: "A", photo: "file:///old/photo.jpg" };
const session = (id: string, status: RecordedWorkout["status"]) => ({ schemaVersion: 1, id, type: "run", status, startedAt: 1000, endedAt: 2000, updatedAt: 2000, activeMs: 1000, revision: 1, seq: 1, epoch: 0, deviceId: "AA:BB:CC:DD:EE:FF", deviceName: null, timeZone: "UTC", restingHr: 50, maxHr: 190, sex: "female", estimatedMaxHr: false, algorithmVersion: 1, link: "off", lastBpm: null, lastSampleAt: null, error: null }) as RecordedWorkout;

async function oldPhone() {
  const s = new MemoryStore();
  await s.setProfile(PROFILE);
  await s.setJournal({ day: "2026-10-01", tag: "alcohol", value: 1 });
  await s.insertJournalTags([{ tag: "custom_sauna", label: "Sauna", isDefault: false, hidden: false, position: 40 }]);
  await s.addLoggedEntries([
    { id: "m1", type: "mood", ts: 100, day: "2026-10-01", data: { valence: "PLEASANT" }, createdAt: 100, source: "pulse" },
    { id: "f1", type: "food", ts: 200, day: "2026-10-01", data: {}, createdAt: 200, source: "health_connect" },
  ]);
  await s.workouts.ingest(session("w1", "completed"), [{ seq: 1, t: 1500, elapsedMs: 500, bpm: 140, epoch: 0, rrMs: [] }], 1);
  await s.workouts.ingest(session("w2", "recording"), [], 0);
  await s.putCoachChat("c1", "Sleep", [{ role: "user", content: "hi" }], 300);
  return s;
}

describe("backup and restore (#109)", () => {
  it("round-trips what Health Connect does not hold, onto a new phone", async () => {
    const b = parseBackup(JSON.stringify(await collectBackup(await oldPhone(), { "pulse.goals": "{\"steps\":9000}", "pulse.hc.changesToken": "secret", "pulse.coach.apiKey": "sk" }, 5)));
    expect(b.settings).toEqual({ "pulse.goals": "{\"steps\":9000}" });
    expect(b.profile?.photo).toBeNull();
    expect(b.logs.map((l) => l.id)).toEqual(["m1"]);
    expect(b.workouts.map((w) => w.session.id)).toEqual(["w1"]);

    const fresh = new MemoryStore();
    await fresh.setProfile({ ...PROFILE, name: "new", photo: null, timeZone: "UTC" });
    await restoreRows(fresh, b);
    expect(await fresh.getProfile()).toMatchObject({ name: "A", timeZone: "Europe/Budapest", photo: null });
    expect(await fresh.allJournal()).toEqual([{ day: "2026-10-01", tag: "alcohol", value: 1 }]);
    expect((await fresh.journalTags()).find((t) => t.tag === "custom_sauna")?.label).toBe("Sauna");
    expect((await fresh.loggedEntries(0, 10)).map((l) => l.id)).toEqual(["m1"]);
    expect((await fresh.workouts.samples("w1")).map((x) => x.bpm)).toEqual([140]);
    expect(await fresh.coachChatMessages("c1")).toEqual([{ role: "user", content: "hi" }]);
  });

  it("refuses a file that is not a Pulse backup", () => {
    expect(() => parseBackup("not json")).toThrow("invalidBackup");
    expect(() => parseBackup(JSON.stringify({ app: "pulse", kind: "export" }))).toThrow("invalidBackup");
    expect(() => parseBackup(JSON.stringify({ app: "pulse", kind: "backup", version: 99 }))).toThrow("invalidBackup");
  });
});
