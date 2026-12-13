// The stores' health records, glucose readings and typed logged entries (Phase 0 contracts), run against the in-memory
// store and the SQLite store (node:sqlite behind expo-sqlite's async API, as in db.writes.test.ts), so the two agree.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { openStore } from "./db";
import { MemoryStore } from "./memory";
import type { LoggedEntryRow, Store } from "./store";
import type { GlucoseReading, HealthRecord } from "./types";

const io = vi.hoisted(() => ({ handles: new Set<DatabaseSync>() }));
vi.mock("expo-sqlite", () => ({
  openDatabaseAsync: async (name: string) => {
    const db = new DatabaseSync(name);
    io.handles.add(db);
    const run = async (sql: string, args: SQLInputValue[] = []) => db.prepare(sql).run(...args);
    return {
      isInTransactionSync: () => db.isTransaction,
      execAsync: async (sql: string) => db.exec(sql),
      getAllAsync: async (sql: string, args: SQLInputValue[] = []) => db.prepare(sql).all(...args),
      getFirstAsync: async (sql: string, args: SQLInputValue[] = []) => db.prepare(sql).get(...args) ?? null,
      runAsync: run,
      prepareAsync: async (sql: string) => ({ executeAsync: (args: SQLInputValue[]) => run(sql, args), finalizeAsync: async () => {} }),
    };
  },
}));

type Open = (onTestFinished: (fn: () => void) => void) => Promise<Store>;
const STORES: [string, Open][] = [
  ["memory", async () => new MemoryStore()],
  [
    "sqlite",
    async (onTestFinished) => {
      const dir = mkdtempSync(join(tmpdir(), "pulse-records-"));
      onTestFinished(() => {
        for (const db of io.handles) db.close();
        io.handles.clear();
        rmSync(dir, { recursive: true, force: true });
      });
      return openStore(join(dir, "records.db"));
    },
  ],
];

const H = 3600;
const T0 = Date.parse("2026-11-02T08:00:00Z") / 1000;
const glucose = (id: string, ts: number, day: string, mgdl: number, extra: Partial<GlucoseReading> = {}): GlucoseReading => ({
  id, ts, day, mgdl, specimenSource: "interstitial_fluid", mealType: null, relationToMeal: null, sourceApplication: "com.example.cgm", ...extra,
});
const ecg = (id: string, day: string, ts: number): HealthRecord => ({ id, kind: "ecg", ts, day, data: { result: "NORMAL_SINUS_RHYTHM", avgBpm: 64 } });
const irn = (id: string, day: string, ts: number): HealthRecord => ({ id, kind: "irn", ts, day, data: { alertWindows: [] } });
const entry = (id: string, type: string, ts: number, day: string, data: unknown, createdAt = ts): LoggedEntryRow => ({ id, type, ts, day, data, createdAt, source: "pulse" });

describe.each(STORES)("%s store", (_, open) => {
  it("keeps glucose readings by id, oldest first, lo <= ts < hi", async ({ onTestFinished }) => {
    const store = await open(onTestFinished);
    await store.upsertGlucose([
      glucose("b", T0 + H, "2026-11-02", 140, { relationToMeal: "after_meal", mealType: "lunch" }),
      glucose("a", T0, "2026-11-02", 95, { relationToMeal: "fasting" }),
      glucose("c", T0 + 24 * H, "2026-11-03", 101),
    ]);
    // Upsert by id: a re-import of the same reading replaces it.
    await store.upsertGlucose([glucose("b", T0 + H, "2026-11-02", 150, { relationToMeal: "after_meal", mealType: "lunch" })]);
    const got = await store.glucoseReadings(T0, T0 + 24 * H);
    expect(got.map((g) => [g.id, g.mgdl])).toEqual([["a", 95], ["b", 150]]);
    expect(got[1]).toEqual(glucose("b", T0 + H, "2026-11-02", 150, { relationToMeal: "after_meal", mealType: "lunch" }));
    expect(await store.glucoseReadings(T0 + 24 * H, T0 + 25 * H)).toHaveLength(1);
  });

  it("drops the range's glucose on clearImported and keeps every health record", async ({ onTestFinished }) => {
    const store = await open(onTestFinished);
    await store.upsertGlucose([glucose("a", T0, "2026-11-02", 95), glucose("c", T0 + 24 * H, "2026-11-03", 101)]);
    await store.upsertHealthRecords([ecg("e1", "2026-11-02", T0), irn("i1", "2026-11-03", T0 + 24 * H)]);
    await store.clearImported({ from: "2026-11-02", to: "2026-11-02" }, T0 - 8 * H, T0 + 16 * H);
    expect((await store.glucoseReadings(0, Number.MAX_SAFE_INTEGER)).map((g) => g.id)).toEqual(["c"]);
    // Health records come from the Google Health API, not the Health Connect import: a re-import leaves them.
    expect((await store.healthRecords()).map((r) => r.id)).toEqual(["i1", "e1"]);
  });

  it("deletes every health record", async ({ onTestFinished }) => {
    const store = await open(onTestFinished);
    await store.upsertHealthRecords([ecg("e1", "2026-11-02", T0), irn("i1", "2026-11-03", T0 + 25 * H)]);
    await store.deleteHealthRecords();
    expect(await store.healthRecords()).toEqual([]);
  });

  it("finds the days of glucose readings by id, each once", async ({ onTestFinished }) => {
    const store = await open(onTestFinished);
    await store.upsertGlucose([glucose("a", T0, "2026-11-02", 95), glucose("b", T0 + H, "2026-11-02", 99), glucose("c", T0 + 24 * H, "2026-11-03", 101)]);
    expect(await store.glucoseDays(["a", "b", "unknown"])).toEqual(["2026-11-02"]);
    expect((await store.glucoseDays(["c", "a"])).sort()).toEqual(["2026-11-02", "2026-11-03"]);
    expect(await store.glucoseDays([])).toEqual([]);
  });

  it("reads logged entries of some types in a range, newest first, and replaces a trend month by its id", async ({ onTestFinished }) => {
    const store = await open(onTestFinished);
    await store.addLoggedEntries([
      entry("w1", "hydration-log", T0, "2026-11-02", { ml: 250 }),
      entry("p1", "lab-panel", T0 - 30 * 24 * H, "2026-10-03", { lab: null, fasting: true, via: "manual", markers: [] }),
      entry("trend:bp:2026-10", "bp-trend", T0 - 31 * 24 * H, "2026-10-02", { month: "2026-10", level: "higher" }),
      entry("trend:ir:2026-10", "ir-trend", T0 - 31 * 24 * H, "2026-10-02", { month: "2026-10", level: "typical" }),
    ]);
    await store.addLoggedEntries([entry("trend:bp:2026-10", "bp-trend", T0 - 31 * 24 * H, "2026-10-02", { month: "2026-10", level: "typical", text: "Typical" })]);
    const trends = await store.loggedEntriesOf(["bp-trend", "ir-trend"]);
    expect(trends.map((e) => e.id).sort()).toEqual(["trend:bp:2026-10", "trend:ir:2026-10"]);
    expect(trends.find((e) => e.type === "bp-trend")?.data).toEqual({ month: "2026-10", level: "typical", text: "Typical" });
    expect((await store.loggedEntriesOf(["lab-panel", "bp-trend", "hydration-log"])).map((e) => e.id)).toEqual(["w1", "p1", "trend:bp:2026-10"]);
    expect((await store.loggedEntriesOf(["lab-panel", "hydration-log"], T0 - 31 * 24 * H, T0)).map((e) => e.id)).toEqual(["p1"]);
    expect(await store.loggedEntriesOf([])).toEqual([]);
  });
});
