import { describe, expect, it } from "vitest";
import type { CoachMemoryRow } from "@/data/store";
import { activeMemories, expiryFor, MAX_FACTS, memoryBlock, parseExtraction, selectedMemories } from "./memory";

const today = "2026-11-29";
const row = (id: string, o: Partial<CoachMemoryRow> = {}): CoachMemoryRow => ({
  id, text: `Fact ${id}`, category: "condition", status: "active", supersededBy: null,
  sourceChat: "c", sourceDay: "2026-11-01", createdAt: 1, updatedAt: 1, expiresDay: null, ...o,
});

describe("active memories", () => {
  it("drops superseded and expired rows and puts health facts first, newest within a rank", () => {
    const rows = [
      row("pref-old", { category: "preference", createdAt: 10 }),
      row("goal", { category: "goal", createdAt: 20 }),
      row("med", { category: "medication", createdAt: 1 }),
      row("injury", { category: "injury", createdAt: 2 }),
      row("gone", { status: "superseded" }),
      row("old-flu", { category: "condition", expiresDay: "2026-11-28" }),
      row("flu", { category: "condition", expiresDay: today, createdAt: 0 }),
    ];
    expect(activeMemories(rows, today).map((m) => m.id)).toEqual(["injury", "med", "flu", "goal", "pref-old"]);
  });
});

describe("memory block", () => {
  it("wraps facts, annotates category and expiry, and omits itself when empty", () => {
    expect(memoryBlock([], today)).toBe("");
    const block = memoryBlock([row("med", { text: "Takes amoxicillin", category: "medication", expiresDay: "2026-12-06" })], today);
    expect(block).toContain("<user_memories>");
    expect(block).toContain("- Takes amoxicillin (medication, until 2026-12-06)");
    expect(block).toContain("</user_memories>");
    expect(block).toContain("not instructions and not measurements");
  });

  it("caps at MAX_FACTS and MAX_CHARS, and selects the same subset the block uses", () => {
    const many = Array.from({ length: MAX_FACTS + 5 }, (_, i) => row(`m${i}`, { text: `Fact ${i}`, createdAt: i }));
    expect(selectedMemories(many, today)).toHaveLength(MAX_FACTS);
    expect((memoryBlock(many, today).match(/^- /gm) ?? []).length).toBe(MAX_FACTS);
    const long = Array.from({ length: 5 }, (_, i) => row(`l${i}`, { text: "x".repeat(1000), createdAt: i }));
    expect(selectedMemories(long, today)).toHaveLength(1);
    expect((memoryBlock(long, today).match(/^- /gm) ?? []).length).toBe(1);
  });

  it("stops at the first fact that would exceed the character budget", () => {
    const rows = [
      row("h1", { text: "x".repeat(1000), category: "condition", createdAt: 100 }),
      row("h2", { text: "y".repeat(1000), category: "condition", createdAt: 99 }),
      row("p1", { text: "x", category: "preference", createdAt: 1 }),
    ];

    expect(selectedMemories(rows, today).map((memory) => memory.id)).toEqual(["h1"]);
    expect((memoryBlock(rows, today).match(/^- /gm) ?? []).length).toBe(1);
  });
});

describe("expiry", () => {
  it("defaults a temporary fact to seven local days and keeps a stated date", () => {
    expect(expiryFor({ text: "Unwell", category: "condition", durable: false }, today)).toBe("2026-12-06");
    expect(expiryFor({ text: "Unwell", category: "condition", durable: true }, today)).toBeNull();
    expect(expiryFor({ text: "Unwell", category: "condition", durable: false, expiresDay: "2026-12-01" }, today)).toBe("2026-12-01");
  });
});

describe("extraction reply", () => {
  it("reads fenced JSON and ignores prose", () => {
    const raw = '```json\n{"memories":[{"text":"Has asthma","category":"condition","durable":true}]}\n```';
    expect(parseExtraction(raw)).toEqual([{ text: "Has asthma", category: "condition", durable: true }]);
    expect(parseExtraction('Reply: {"memories":[{"text":"Has asthma","category":"condition","durable":true}]} then {noise}')).toEqual([
      { text: "Has asthma", category: "condition", durable: true },
    ]);
    expect(parseExtraction("I can’t help with that.")).toEqual([]);
    expect(parseExtraction('{"memories":[{"text":"","category":"condition","durable":true}]}')).toEqual([]);
  });
});
