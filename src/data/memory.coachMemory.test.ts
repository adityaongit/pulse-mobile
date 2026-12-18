import { describe, expect, it } from "vitest";
import { openMemoryStore } from "./memory";
import type { CoachMemoryRow } from "./store";

const mem = (id: string, o: Partial<CoachMemoryRow> = {}): CoachMemoryRow => ({
  id, text: `Fact ${id}`, category: "condition", status: "active", supersededBy: null,
  sourceChat: "chat-1", sourceDay: "2026-11-29", createdAt: 100, updatedAt: 100, expiresDay: null, ...o,
});

describe("coach memories", () => {
  it("upserts, lists oldest first, and returns copies", async () => {
    const s = openMemoryStore();
    await s.putCoachMemory(mem("b", { createdAt: 200 }));
    await s.putCoachMemory(mem("a", { createdAt: 100 }));
    expect((await s.coachMemories()).map((m) => m.id)).toEqual(["a", "b"]);
    (await s.coachMemories())[0].text = "changed";
    expect((await s.coachMemories())[0].text).toBe("Fact a");
    await s.putCoachMemory(mem("a", { text: "Updated", supersededBy: "b", status: "superseded" }));
    expect((await s.coachMemories())[0]).toMatchObject({ text: "Updated", supersededBy: "b", status: "superseded" });
  });

  it("deletes one or every memory", async () => {
    const s = openMemoryStore();
    await s.putCoachMemory(mem("a"));
    await s.putCoachMemory(mem("b"));
    await s.deleteCoachMemories("a");
    expect((await s.coachMemories()).map((m) => m.id)).toEqual(["b"]);
    await s.deleteCoachMemories();
    expect(await s.coachMemories()).toEqual([]);
  });

  it("clearAll drops memories", async () => {
    const s = openMemoryStore();
    await s.putCoachMemory(mem("a"));
    await s.clearAll();
    expect(await s.coachMemories()).toEqual([]);
  });
});
