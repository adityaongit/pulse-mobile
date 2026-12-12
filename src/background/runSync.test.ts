// A clear (reset, sample data) against a sync run: the run's steps are fakes, the lock is the real one over a fake
// AsyncStorage, and the Store is in memory.
import { afterEach, expect, it, vi } from "vitest";
import { MemoryStore } from "@/data/memory";
import type { Profile } from "@/data/types";

const fake = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  sync: vi.fn(async () => ({ counts: {}, warnings: [] as string[] })),
}));

vi.mock("react-native", () => ({ AppState: { currentState: "active", addEventListener: () => ({ remove: () => {} }) } }));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (k: string) => fake.storage.get(k) ?? null,
    setItem: async (k: string, v: string) => void fake.storage.set(k, v),
    removeItem: async (k: string) => void fake.storage.delete(k),
  },
}));
vi.mock("../../modules/pulse-widgets", () => ({ widgetEpoch: () => null }));
vi.mock("@/widgets/publish", () => ({ refreshWidgets: async () => {} }));
vi.mock("./log", () => ({ appendLog: async () => {} }));
vi.mock("./alerts", () => ({ notifyAfterRun: async () => {} }));
vi.mock("./maintenance", () => ({ maintainStorage: async () => {} }));
vi.mock("@/data/db", () => ({ openStore: async () => new MemoryStore() }));
vi.mock("@/health/sync", () => ({ syncHealthConnect: fake.sync }));
vi.mock("@/health/connect", () => ({ skippedTypes: () => [] }));
vi.mock("@/health/dataGaps", () => ({ runDataGapChecks: async () => {} }));
vi.mock("@/pipeline", () => ({ runPipeline: async () => ({ days: 0, stage1Reran: 0 }) }));
vi.mock("@/lib/telemetry", () => ({
  errorKind: () => "error",
  log: async () => {},
  report: () => {},
  reportError: () => {},
  traced: (_name: string, _tags: unknown, fn: () => unknown) => fn(),
}));

const { runSync, withRunsPaused } = await import("./runSync");
const { LOCK_KEY } = await import("./lock");

const PROFILE = { birthDate: "1990-01-01", sex: "male", maxHr: null, heightCm: 180, timeZone: "UTC" } as Profile;
const sync = (store: MemoryStore, owner: "app" | "task" = "task") => runSync(store, PROFILE, "health_connect", { timeZone: "UTC", owner });

afterEach(() => {
  vi.useRealTimers();
  fake.storage.clear();
});

it("a clear waits for the run in flight in this runtime, skips a run asked for meanwhile, then lets runs go", async () => {
  const store = new MemoryStore();
  let finish = () => {};
  fake.sync.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve({ counts: {}, warnings: [] }))));
  const order: string[] = [];
  // An app-owned run: the lock lets the app's clear past it (an owner may re-take its own), so only the join holds it.
  const run = sync(store, "app").then(() => order.push("run"));
  await vi.waitFor(() => expect(fake.sync).toHaveBeenCalled());
  const clear = withRunsPaused(async () => {
    order.push("clear");
    expect(await sync(store)).toMatchObject({ ran: false });
  });
  await new Promise((r) => setTimeout(r, 20));
  expect(order).toEqual([]);
  finish();
  await clear;
  await run;
  expect(order).toEqual(["run", "clear"]);
  expect(fake.storage.has(LOCK_KEY)).toBe(false);
  expect(await sync(store)).toMatchObject({ ran: true });
});

it("a clear waits for the background task's run in another runtime (its lock), and holds the lock while it works", async () => {
  vi.useFakeTimers();
  fake.storage.set(LOCK_KEY, JSON.stringify({ owner: "task", ts: Date.now() }));
  let lockDuringClear: string | undefined;
  const clear = withRunsPaused(async () => void (lockDuringClear = fake.storage.get(LOCK_KEY)));
  await vi.advanceTimersByTimeAsync(5_000);
  expect(lockDuringClear).toBeUndefined();
  fake.storage.delete(LOCK_KEY); // the task's run ends
  await vi.advanceTimersByTimeAsync(1_500);
  await clear;
  expect(JSON.parse(lockDuringClear!)).toMatchObject({ owner: "app" });
  expect(fake.storage.has(LOCK_KEY)).toBe(false);
});
