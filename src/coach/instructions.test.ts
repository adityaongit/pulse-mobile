import { describe, expect, it } from "vitest";
import { MemoryStore } from "@/data/memory";
import type { Profile } from "@/data/types";
import type { QueryCtx } from "@/queries/ctx";
import type { CoachMemoryRow } from "@/data/store";
import { coachInstructions } from "./instructions";

const ctx: QueryCtx = { store: new MemoryStore(), profile: { birthDate: "1990-01-01", sex: "male", maxHr: 183, heightCm: 178, timeZone: "Asia/Kolkata" } as Profile, timeZone: "Asia/Kolkata", today: "2026-11-29", now: 1, sync: { lastSyncTs: null, firstDay: null, lastError: null } };
const mem: CoachMemoryRow = { id: "m", text: "Takes amoxicillin", category: "medication", status: "active", supersededBy: null, sourceChat: null, sourceDay: "2026-11-29", createdAt: 1, updatedAt: 1, expiresDay: null };

describe("coach instructions with memories", () => {
  it("puts the block after the language line and before the person's notes", () => {
    const out = coachInstructions(ctx, undefined, "Short and direct.", [mem]);
    expect(out.indexOf("<user_memories>")).toBeGreaterThan(out.indexOf("Reply in English"));
    expect(out.indexOf("<user_memories>")).toBeLessThan(out.indexOf("<user_notes>"));
    expect(out).toContain("Takes amoxicillin");
  });
  it("omits the block when there are none", () => {
    expect(coachInstructions(ctx)).not.toContain("<user_memories>");
  });
});
