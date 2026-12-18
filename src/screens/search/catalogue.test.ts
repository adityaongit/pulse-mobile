import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { searchEntries } from "@/lib/search";
import { CATALOGUE, SUGGESTED } from "./catalogue";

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
