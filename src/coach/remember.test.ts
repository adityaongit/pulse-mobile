import { MemoryStore } from "@/data/memory";
import { describe, expect, it, vi } from "vitest";
import { memoriesWhen, rememberTurn, type RememberDeps } from "./remember";

const base = (over: Partial<RememberDeps> = {}): RememberDeps => ({
  store: new MemoryStore(),
  extract: async () => JSON.stringify({ memories: [{ text: "Has asthma", category: "condition", durable: true }] }),
  allow: () => true,
  enabled: async () => true,
  today: () => "2026-11-29",
  notify: vi.fn(),
  onError: vi.fn(),
  ...over,
});

describe("rememberTurn", () => {
  it("does nothing when remembering is off or the guard denies", async () => {
    const off = base({ enabled: async () => false });
    await rememberTurn(off, "c", "I have asthma");
    expect(off.notify).not.toHaveBeenCalled();
    const denied = base({ allow: () => false });
    await rememberTurn(denied, "c", "I have asthma");
    expect(denied.notify).not.toHaveBeenCalled();
  });
  it("captures and notifies with the ids and first text", async () => {
    const d = base();
    await rememberTurn(d, "c", "I have asthma");
    expect(d.notify).toHaveBeenCalledWith(expect.objectContaining({ chatId: "c", ids: [expect.any(String)], text: "Has asthma" }));
  });
  it("reports a failure without throwing", async () => {
    const d = base({ extract: async () => { throw new Error("provider down"); } });
    await rememberTurn(d, "c", "I have asthma");
    expect(d.onError).toHaveBeenCalled();
    expect(d.notify).not.toHaveBeenCalled();
  });
  it("does not even read the rows when remembering is off", async () => {
    const load = vi.fn(async () => []);
    expect(await memoriesWhen(false, load)).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    expect(await memoriesWhen(true, load)).toEqual([]);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
