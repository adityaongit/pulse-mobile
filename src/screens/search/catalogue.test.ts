import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MemoryStore } from "@/data/memory";
import { DASHBOARD_METRICS } from "@/lib/dashboard";
import { searchEntries } from "@/lib/search";
import type { QueryCtx } from "@/queries/ctx";
import { getHomeDashboard } from "@/queries/homeExtras";
import { BY_ID, CATALOGUE, SUGGESTED } from "./catalogue";

const APP = join(__dirname, "../../../app");
/** The route file behind an href: /health/energy → app/health/energy.tsx, /metric/hrv → app/metric/[key].tsx. */
function routeExists(href: string) {
  const parts = href.split(/[?#]/)[0].split("/").filter(Boolean);
  const dir = parts.slice(0, -1).join("/");
  const last = parts.at(-1)!;
  const files = [join(APP, dir, `${last}.tsx`), join(APP, "(tabs)", `${last}.tsx`), join(APP, dir, "[key].tsx"), join(APP, dir, "[score].tsx")];
  return files.some(existsSync);
}

describe("catalogue", () => {
  it("has unique ids", () => {
    expect(new Set(CATALOGUE.map((e) => e.id)).size).toBe(CATALOGUE.length);
  });
  it("opens only routes that exist", () => {
    for (const e of CATALOGUE) expect(routeExists(e.href), e.href).toBe(true);
  });
  it("resolves every name", () => {
    for (const e of CATALOGUE) {
      expect(e.label, e.id).not.toMatch(/^[\w-]+[.:][\w.:-]+$/);
      expect(e.en, e.id).toBe(e.label);
    }
  });
  it("opens each dashboard metric where Home's row opens it", async () => {
    const today = "2026-10-02";
    const ctx: QueryCtx = { store: new MemoryStore(), profile: { birthDate: "1990-01-01", sex: "male", maxHr: 183, heightCm: 178, timeZone: "UTC" }, timeZone: "UTC", today, now: Date.parse(`${today}T12:00:00Z`) / 1000, sync: { lastSyncTs: null, firstDay: null, lastError: null } };
    const { keyStats } = await getHomeDashboard(today, ctx, DASHBOARD_METRICS.map((m) => m.key));
    // Search lists Recovery as its page and has no row for restorative %, which opens the same Trend View as restorative.
    for (const row of keyStats.filter((r) => r.key !== "recovery" && r.key !== "restorative_pct")) expect(BY_ID.get(row.key)?.href, row.key).toBe(row.href);
    expect(BY_ID.get("lean_mass")!.href).toBe("/trend/lean_mass");
  });
  it("suggests real entries", () => {
    for (const id of SUGGESTED) expect(CATALOGUE.some((e) => e.id === id), id).toBe(true);
  });
  it.each([
    ["vo2", "vo2max"],
    ["rhr", "rhr"],
    ["resting hr", "rhr"],
    ["sleep score", "sleep"],
    ["readiness", "recovery"],
    ["pulse age", "healthspan"],
    ["hr", "heartRate"],
    ["notifications", "notifications"],
  ])("%s → %s first", (q, id) => {
    expect(searchEntries(CATALOGUE, q)[0]?.id).toBe(id);
  });
});
