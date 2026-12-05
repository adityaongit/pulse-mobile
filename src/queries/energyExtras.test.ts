// Energy Bank's detail page over the 180-day demo seed: the charge sources add up to the day's charge, the drains are
// the biggest three in time order, and the comparison with recent days appears once there are enough of them.
import { beforeAll, describe, expect, it } from "vitest";
import { MemoryStore } from "@/data/memory";
import { seedDemo } from "@/data/seed";
import type { Profile } from "@/data/types";
import { addDays } from "@/lib/time";
import { runPipeline } from "@/pipeline";
import type { QueryCtx } from "./ctx";
import { getEnergy, rises } from "./energyExtras";

const TZ = "Asia/Kolkata";
const TODAY = "2026-10-02";
const NOW = Date.parse("2026-10-02T14:00:00+05:30") / 1000;
const PROFILE: Profile = { birthDate: "1990-01-01", sex: "male", maxHr: 183, heightCm: 178, timeZone: TZ };
let ctx: QueryCtx;

beforeAll(async () => {
  const store = new MemoryStore();
  await seedDemo(store, { today: TODAY, timeZone: TZ, now: NOW });
  await runPipeline(store, PROFILE, { today: TODAY });
  ctx = { store, profile: PROFILE, timeZone: TZ, today: TODAY, now: NOW, sync: { lastSyncTs: NOW, firstDay: addDays(TODAY, -179), lastError: null } };
}, 120_000);

describe("rises", () => {
  it("sums only the increases, skipping gaps", () => {
    expect(rises([10, 12, null, 11, 15, 14], 0, 6)).toBe(2 + 4);
    expect(rises([10, 12, 15], 1, 2)).toBe(0);
  });
});

describe("getEnergy", () => {
  it("adds the charge sources up to the day's charge and lists the biggest drains in time order", async () => {
    let scored = 0;
    for (let k = 1; k < 40; k++) {
      const vm = await getEnergy(addDays(TODAY, -k), ctx);
      const eb = vm.bank.value;
      if (!eb) continue;
      scored++;
      const total = vm.charges.reduce((s, c) => s + c.amount, 0);
      // Calm time is the rest of the charge, so the parts add up unless sleep and naps alone exceed it.
      if (vm.charges.some((c) => c.kind === "calm")) expect(total).toBe(Math.round(eb.charged));
      expect(vm.charges.every((c) => c.amount > 0)).toBe(true);
      expect(vm.drains.length).toBeLessThanOrEqual(3);
      expect(vm.drains.map((d) => d.start)).toEqual([...vm.drains.map((d) => d.start)].sort((a, b) => a - b));
      for (const d of vm.drains) expect(d.end).toBeGreaterThanOrEqual(d.start);
    }
    expect(scored).toBeGreaterThan(20);
    expect((await getEnergy(addDays(TODAY, -5), ctx)).versusUsual).not.toBeNull();
  });

  it("has nothing to list on a day without a score", async () => {
    const vm = await getEnergy(addDays(TODAY, -400), ctx);
    expect(vm.bank.value).toBeNull();
    expect(vm.charges).toEqual([]);
    expect(vm.drains).toEqual([]);
    expect(vm.versusUsual).toBeNull();
  });
});
