// The sync without a device: Health Connect's reads are mocked over fixed records, the Store is in memory. Checks the
// importer-version re-import (it replaces what an old import wrote) and the single source behaviour (every app kept).
import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = new Map<string, string>();
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (k: string) => storage.get(k) ?? null,
    setItem: async (k: string, v: string) => void storage.set(k, v),
    multiSet: async (kv: [string, string][]) => kv.forEach(([k, v]) => storage.set(k, v)),
    multiRemove: async (ks: string[]) => ks.forEach((k) => storage.delete(k)),
  },
}));
vi.mock("react-native-health-connect", () => ({
  getChanges: vi.fn(async () => ({ nextChangesToken: "tok", upsertionChanges: [], deletionChanges: [], hasMore: false, changesTokenExpired: false })),
}));
vi.mock("@/health/connect", async (actual) => ({
  ...(await actual<typeof import("@/health/connect")>()),
  ensureInitialized: vi.fn(async () => true),
  permissionState: vi.fn(),
  readAll: vi.fn(),
}));

const { MemoryStore } = await import("@/data/memory");
const { emptyMetrics } = await import("@/data/types");
const { permissionState, readAll } = await import("@/health/connect");
const { BACKGROUND_REFUSED, FULL_READ_WAITS, IMPORT_VERSION, RATE_LIMITED, dayOfStoredRecords, fullReason, syncHealthConnect, windowPlan } = await import("./sync");
const { IMPORT_STATE_KEY } = await import("./importState");

const TZ = "UTC";
const NOW = new Date("2026-10-07T12:00:00Z");
const FITBIT = "com.fitbit.FitbitMobile";
const sec = (iso: string) => Date.parse(iso) / 1000;
const iso = (s: number) => new Date(s * 1000).toISOString();
const meta = (id: string, dataOrigin: string, type?: number) => ({ id, dataOrigin, ...(type != null && { device: { type } }) });

/** Fixed Health Connect contents. */
function fixture() {
  const steps: object[] = [];
  const calories: object[] = [];
  const sleep: object[] = [];
  for (const day of ["2026-10-03", "2026-10-04", "2026-10-06", "2026-10-07"]) {
    // The band: a 5-minute walk of 120 steps a minute. The phone (Fitbit app, phone device): the same walk as one hour.
    for (let i = 0; i < 5; i++) {
      steps.push({ metadata: meta(`b-${day}-${i}`, FITBIT, 6), startTime: `${day}T10:0${i}:00Z`, endTime: `${day}T10:0${i + 1}:00Z`, count: 120 });
    }
    steps.push({ metadata: meta(`p-${day}`, FITBIT, 2), startTime: `${day}T10:00:00Z`, endTime: `${day}T11:00:00Z`, count: 590 });
    calories.push({ metadata: meta(`c-${day}`, FITBIT), startTime: `${day}T00:00:00Z`, endTime: `${day}T10:00:00Z`, energy: { inKilocalories: 1000 } });
    sleep.push({ metadata: meta(`s-${day}`, FITBIT, 6), startTime: iso(sec(`${day}T00:00:00Z`) - 3600), endTime: `${day}T06:00:00Z`, stages: [] });
  }
  // 2026-10-05: only another app wrote anything.
  steps.push({ metadata: meta("other-05", "com.oneplus.health", 2), startTime: "2026-10-05T09:00:00Z", endTime: "2026-10-05T10:00:00Z", count: 3000 });
  calories.push({ metadata: meta("other-cal-05", "com.oneplus.health"), startTime: "2026-10-05T00:00:00Z", endTime: "2026-10-05T10:00:00Z", energy: { inKilocalories: 900 } });
  return { Steps: steps, TotalCaloriesBurned: calories, SleepSession: sleep } as Record<string, { metadata: { dataOrigin: string }; startTime: string; endTime: string }[]>;
}

const hc = { readAll: vi.mocked(readAll), permissionState: vi.mocked(permissionState) };
const NO_CHANGES = { nextChangesToken: "tok", upsertionChanges: [], deletionChanges: [], hasMore: false, changesTokenExpired: false };
/** A write since the last sync, on `day`: the window is read again (no deletion, which would re-import it all). */
const WRITTEN = (day: string) => ({ nextChangesToken: "tok2", upsertionChanges: [{ record: { startTime: `${day}T00:00:00Z` } }], deletionChanges: [], hasMore: false, changesTokenExpired: false });

beforeEach(async () => {
  storage.clear();
  vi.clearAllMocks();
  vi.mocked((await import("react-native-health-connect")).getChanges).mockResolvedValue(NO_CHANGES as never);
  const data = fixture();
  hc.permissionState.mockResolvedValue({ granted: ["Steps", "TotalCaloriesBurned", "SleepSession", "HeartRate"], missing: [], history: true, background: true });
  hc.readAll.mockImplementation(startTimeRead(data));
});

/**
 * Health Connect's read (AOSP RecordHelper.getReadTableWhereClause): the records whose START (an instant record's time)
 * falls in [start, end), not every record overlapping the range.
 */
const startTimeRead = (data: Record<string, { metadata: { dataOrigin: string }; startTime?: string; time?: string }[]>) =>
  (async (type: string, range: { start: Date; end: Date }, _page?: number) =>
    (data[type] ?? []).filter((r) => {
      const t = Date.parse((r.startTime ?? r.time)!);
      return t >= range.start.getTime() && t < range.end.getTime();
    })) as never;

async function staleStore() {
  const store = new MemoryStore();
  await store.setProfile({ birthDate: "1999-06-01", sex: "male", maxHr: null, heightCm: 173, timeZone: TZ });
  // What the first importer wrote: the per-minute maxima summed (1,150 steps), the band's and the phone's calories
  // added, a phone-only day, a derived minute count and a stray per-minute step.
  await store.upsertMetrics(
    ["2026-10-03", "2026-10-04", "2026-10-05", "2026-10-06"].map((day) => ({ ...emptyMetrics(day), steps: day === "2026-10-05" ? 3000 : 1150, calories: 4700 })),
  );
  await store.upsertDailyValues([{ day: "2026-10-05", key: "light_minutes", value: 60 }]);
  await store.putSteps([{ ts: sec("2026-10-05T15:00:00Z"), v: 40 }]);
  await store.upsertExercises([{ id: "phone-walk", day: "2026-10-06", startTs: sec("2026-10-06T08:00:00Z"), endTs: sec("2026-10-06T08:30:00Z"), type: "WALKING", name: null, calories: null, distanceM: null }]);
  await store.setSyncState({ lastSyncTs: sec("2026-10-07T06:00:00Z"), firstDay: "2026-10-03", lastError: null });
  storage.set("pulse.hc.changesToken", "old");
  storage.set(IMPORT_STATE_KEY, JSON.stringify({ version: 1, policy: "all" }));
  return store;
}

describe("fullReason", () => {
  const base = { requested: false, lastSyncTs: 1, hasNights: true, hasToken: true, newlyGranted: 0, imported: { version: IMPORT_VERSION } };
  it("names why a sync reads the whole window, and is null when it does not", () => {
    expect(fullReason(base)).toBeNull();
    expect(fullReason({ ...base, hasToken: false })).toBe("no_changes_token");
    expect(fullReason({ ...base, newlyGranted: 2 })).toBe("newly_granted_types");
    expect(fullReason({ ...base, hasNights: false })).toBe("no_nights");
    expect(fullReason({ ...base, imported: null })).toBe("no_import_state");
    expect(fullReason({ ...base, imported: { version: IMPORT_VERSION - 1 } })).toBe("importer_version");
  });
});

describe("windowPlan", () => {
  const base = { requested: false, lastSyncTs: 1, hasNights: true, hasToken: true, newlyGranted: 0 };
  it("re-imports when the importer version changed, or nothing was recorded", () => {
    expect(windowPlan({ ...base, imported: { version: IMPORT_VERSION } })).toEqual({ full: false, reimport: false });
    expect(windowPlan({ ...base, imported: { version: IMPORT_VERSION - 1 } })).toEqual({ full: true, reimport: true });
    expect(windowPlan({ ...base, imported: null })).toEqual({ full: true, reimport: true });
  });
  it("reads the full window without re-importing for the old reasons", () => {
    const imported = { version: IMPORT_VERSION };
    expect(windowPlan({ ...base, imported, requested: true })).toEqual({ full: true, reimport: false });
    expect(windowPlan({ ...base, imported, hasToken: false })).toEqual({ full: true, reimport: false });
    expect(windowPlan({ ...base, imported, newlyGranted: 1 })).toEqual({ full: true, reimport: false });
    expect(windowPlan({ ...base, imported, hasNights: false })).toEqual({ full: true, reimport: false });
  });
});

describe("syncHealthConnect re-import", () => {
  it("keeps a minimum-duration workout when another app supplies a shorter titled copy", async () => {
    const store = await staleStore();
    const startTime = "2026-10-06T08:00:00Z";
    const data = { ...fixture(), ExerciseSession: [
      { metadata: meta("valid", FITBIT), startTime, endTime: "2026-10-06T08:02:00Z", exerciseType: 8 },
      { metadata: meta("short", "com.samsung"), startTime, endTime: "2026-10-06T08:01:59Z", exerciseType: 8, title: "Ride" },
    ] };
    hc.permissionState.mockResolvedValue({ granted: ["ExerciseSession"], missing: [], history: true, background: true });
    hc.readAll.mockImplementation(startTimeRead(data));
    await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    expect((await store.allExercises()).map((e) => e.id)).toEqual(["valid"]);
  });

  it("keeps one copy when the Health app's manual strength log and Hevy's session differ", async () => {
    const store = await staleStore();
    const data = {
      ...fixture(),
      ExerciseSession: [
        { metadata: meta("health", "com.google.android.apps.fitness"), startTime: "2026-10-06T08:00:00Z", endTime: "2026-10-06T08:45:00Z", exerciseType: 81 },
        { metadata: meta("hevy", "com.hevy"), startTime: "2026-10-06T08:10:00Z", endTime: "2026-10-06T09:10:00Z", exerciseType: 70 },
      ],
    };
    hc.permissionState.mockResolvedValue({ granted: ["ExerciseSession", "SleepSession"], missing: [], history: true, background: true });
    hc.readAll.mockImplementation(startTimeRead(data));
    await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    expect((await store.allExercises()).map((e) => e.id)).toEqual(["hevy"]);
  });

  it("removes a previously imported copy when an incremental read selects another source", async () => {
    const store = await staleStore();
    const a = { metadata: meta("ride-a", FITBIT), startTime: "2026-10-06T08:00:00Z", endTime: "2026-10-06T08:30:00Z", exerciseType: 8, title: undefined as string | undefined };
    const data = { ...fixture(), ExerciseSession: [a] };
    hc.permissionState.mockResolvedValue({ granted: ["ExerciseSession", "SleepSession"], missing: [], history: true, background: true });
    hc.readAll.mockImplementation(startTimeRead(data));
    await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    expect((await store.allExercises()).map((e) => e.id)).toEqual(["ride-a"]);
    await store.upsertExercises([{ id: "outside", day: "2026-10-01", startTs: sec("2026-10-01T08:00:00Z"), endTs: sec("2026-10-01T08:30:00Z"), type: "BIKING", name: null, calories: null, distanceM: null }]);
    data.ExerciseSession.push({ ...a, metadata: meta("ride-b", "com.samsung"), title: "Morning ride" });
    vi.mocked((await import("react-native-health-connect")).getChanges).mockResolvedValue(WRITTEN("2026-10-06") as never);
    const result = await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    expect(result.counts.reimport).toBeUndefined();
    expect((await store.allExercises()).map((e) => e.id).sort()).toEqual(["outside", "ride-b"]);
    expect(await store.takeIntradayDirty()).toContain("2026-10-06");
  });

  it("replaces what the old importer wrote for every day in the window, keeping every app and the largest source per day", async () => {
    const store = await staleStore();
    const r = await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    expect(r.counts).toMatchObject({ reimport: 1, full: 1 });
    expect(r.from).toBe("2026-10-03");
    // The largest source per day (the band's 600 steps against the phone's 590, not 1,150 added up); the other app's day stays.
    const metrics = new Map((await store.allMetrics()).map((m) => [m.day, m]));
    expect(metrics.get("2026-10-04")).toMatchObject({ steps: 600, calories: 1000 });
    expect(metrics.get("2026-10-06")).toMatchObject({ steps: 600, calories: 1000 });
    expect(metrics.get("2026-10-05")).toMatchObject({ steps: 3000, calories: 900 });
    // Stale derived values, per-minute steps and workouts in the window are replaced too.
    expect((await store.readSteps(sec("2026-10-05T00:00:00Z"), sec("2026-10-06T00:00:00Z"))).some((s) => s.v === 40)).toBe(false);
    expect((await store.allExercises()).map((e) => e.id)).toEqual([]);
    // The derived minutes come from the band's own minutes: 5 light ones, not the phone's 60.
    const derived = await store.dailyValues({ from: "2026-10-06", to: "2026-10-06" });
    expect(derived.find((v) => v.key === "light_minutes")?.value).toBe(5);
    // The phone's spread steps are kept too (every app's records are): the band's five minutes, the largest per minute, then the rest of the hour.
    const minutes = (await store.readSteps(sec("2026-10-06T00:00:00Z"), sec("2026-10-07T00:00:00Z"))).map((s) => s.v);
    expect(minutes).toHaveLength(60);
    expect(minutes.slice(0, 5)).toEqual([120, 120, 120, 120, 120]);
    expect(JSON.parse(storage.get(IMPORT_STATE_KEY)!)).toEqual({ version: IMPORT_VERSION });
  });

  it("re-imports once: the next sync is incremental again", async () => {
    const store = await staleStore();
    await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    const again = await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    expect(again.counts.reimport).toBeUndefined();
    expect(again.counts.full).toBeUndefined();
  });

  it("leaves days out of stage 1 when a sync brings the same samples again, and puts back a day whose samples changed", async () => {
    const store = await staleStore();
    await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    expect((await store.takeIntradayDirty()).length).toBeGreaterThan(0);

    // Health Connect reports a change (another record, written again), so the window is read; its samples are the same.
    const { getChanges } = await import("react-native-health-connect");
    const changed = { nextChangesToken: "tok2", upsertionChanges: [{ record: { startTime: "2026-10-07T00:00:00Z" } }], deletionChanges: [], hasMore: false, changesTokenExpired: false };
    vi.mocked(getChanges).mockResolvedValue(changed as never);
    await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    expect(await store.takeIntradayDirty()).toEqual([]);

    const data = fixture();
    data.Steps.push({ metadata: { id: "b-late", dataOrigin: FITBIT, device: { type: 6 } }, startTime: "2026-10-07T11:00:00Z", endTime: "2026-10-07T11:01:00Z", count: 90 } as never);
    hc.readAll.mockImplementation(startTimeRead(data));
    await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    expect(await store.takeIntradayDirty()).toEqual(["2026-10-07"]);
  });

  it("reads nothing when Health Connect reports no change since the last sync on the same day", async () => {
    const { getChanges } = await import("react-native-health-connect");
    vi.mocked(getChanges).mockResolvedValue({ nextChangesToken: "tok", upsertionChanges: [], deletionChanges: [], hasMore: false, changesTokenExpired: false } as never);
    const store = await staleStore();
    await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    hc.readAll.mockClear();
    const later = new Date(NOW.getTime() + 15 * 60_000);
    const r = await syncHealthConnect(store, { timeZone: TZ, now: later, historyDays: 5 });
    expect(r.unchanged).toBe(true);
    expect(hc.readAll).not.toHaveBeenCalled();
    expect((await store.getSyncState()).lastSyncTs).toBe(later.getTime() / 1000);

    // A deletion is a change: the window is read again.
    vi.mocked(getChanges).mockResolvedValue({ nextChangesToken: "tok3", upsertionChanges: [], deletionChanges: [{ recordId: "x" }], hasMore: false, changesTokenExpired: false } as never);
    const again = await syncHealthConnect(store, { timeZone: TZ, now: later, historyDays: 5 });
    expect(again.unchanged).toBeUndefined();
    expect(hc.readAll).toHaveBeenCalled();
  });

  it("a record deleted in Health Connect takes what it made with it: the window is replaced, no whole re-import", async () => {
    const { getChanges } = await import("react-native-health-connect");
    const store = await staleStore();
    await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    // Something an earlier sync brought in that Health Connect no longer has, inside the sync window (the last sync's day).
    await store.upsertDailyValues([{ day: "2026-10-07", key: "calories_in", value: 642 }]);
    await store.upsertExercises([{ id: "gone", day: "2026-10-07", startTs: sec("2026-10-07T08:00:00Z"), endTs: sec("2026-10-07T08:30:00Z"), type: "RUNNING", name: null, calories: null, distanceM: null }]);
    const later = new Date(NOW.getTime() + 15 * 60_000);
    vi.mocked(getChanges).mockResolvedValue({ nextChangesToken: "tok2", upsertionChanges: [], deletionChanges: [{ recordId: "x" }], hasMore: false, changesTokenExpired: false } as never);
    const r = await syncHealthConnect(store, { timeZone: TZ, now: later, historyDays: 5 });
    expect(r.counts.reimport).toBeUndefined();
    expect(r.counts.full).toBeUndefined();
    expect(r.counts.deleted).toBe(1);
    expect((await store.dailyValues()).some((v) => v.key === "calories_in")).toBe(false);
    expect((await store.allExercises()).some((e) => e.id === "gone")).toBe(false);
  });

  it("a deleted record Pulse holds reaches back to its day, however old", async () => {
    const { getChanges } = await import("react-native-health-connect");
    const store = await staleStore();
    await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    await store.upsertExercises([{ id: "old-run", day: "2026-10-03", startTs: sec("2026-10-03T08:00:00Z"), endTs: sec("2026-10-03T08:30:00Z"), type: "RUNNING", name: null, calories: null, distanceM: null }]);
    await store.upsertDailyValues([{ day: "2026-10-03", key: "calories_in", value: 500 }]);
    const later = new Date(NOW.getTime() + 15 * 60_000);
    vi.mocked(getChanges).mockResolvedValue({ nextChangesToken: "tok2", upsertionChanges: [], deletionChanges: [{ recordId: "old-run" }], hasMore: false, changesTokenExpired: false } as never);
    const r = await syncHealthConnect(store, { timeZone: TZ, now: later, historyDays: 5 });
    expect(r.from).toBe("2026-10-03");
    expect((await store.allExercises()).some((e) => e.id === "old-run")).toBe(false);
    expect((await store.dailyValues()).some((v) => v.day === "2026-10-03" && v.key === "calories_in")).toBe(false);
  });

  it("finds the day of a stored workout, night or log by the deleted record's id", async () => {
    const store = new MemoryStore();
    await store.upsertExercises([{ id: "w1", day: "2026-10-02", startTs: 1, endTs: 2, type: "RUNNING", name: null, calories: null, distanceM: null }]);
    await store.addLoggedEntries([{ id: "hc-food-f1", type: "nutrition-log", ts: 3, day: "2026-09-30", data: {}, createdAt: 3, source: "health_connect" }]);
    expect(await dayOfStoredRecords(store, ["unknown"])).toBeNull();
    expect(await dayOfStoredRecords(store, ["w1"])).toBe("2026-10-02");
    expect(await dayOfStoredRecords(store, ["w1", "f1"])).toBe("2026-09-30");
    expect(await dayOfStoredRecords(store, [])).toBeNull();
  });

  it("still reads an import state stored by an older app, with a policy: current version, no re-import", async () => {
    const store = await staleStore();
    await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    storage.set(IMPORT_STATE_KEY, JSON.stringify({ version: IMPORT_VERSION, policy: "fitbit_only" }));
    const r = await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    expect(r.counts.reimport).toBeUndefined();
  });

  it("an install that stored an older version re-imports once under the single behaviour", async () => {
    const store = await staleStore();
    storage.set(IMPORT_STATE_KEY, JSON.stringify({ version: IMPORT_VERSION - 1, policy: "fitbit_only" }));
    const r = await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 5 });
    expect(r.counts.reimport).toBe(1);
    expect(JSON.parse(storage.get(IMPORT_STATE_KEY)!)).toEqual({ version: IMPORT_VERSION });
  });
});

// Health Connect returns a record only to the read its start falls in (startTimeRead above), so a read from a local
// midnight misses the night that began the evening before, and a day's read misses a record begun the day before.
describe("syncHealthConnect under Health Connect's start-time reads", () => {
  const band = (id: string) => meta(id, FITBIT, 6);
  const stage = (startTime: string, endTime: string, s: number) => ({ startTime, endTime, stage: s });
  const D = "2026-10-05";

  /** Two staged nights around D (A ends on D, begun at 23:00 the evening before), a nap on D, their nightly readings. */
  function nights() {
    const SleepSession = [
      { metadata: band("nightA"), startTime: "2026-10-04T23:00:00Z", endTime: "2026-10-05T07:00:00Z", stages: [stage("2026-10-04T23:00:00Z", "2026-10-05T01:00:00Z", 4), stage("2026-10-05T01:00:00Z", "2026-10-05T03:00:00Z", 5), stage("2026-10-05T03:00:00Z", "2026-10-05T07:00:00Z", 6)] },
      { metadata: band("nap"), startTime: "2026-10-05T14:00:00Z", endTime: "2026-10-05T14:40:00Z", stages: [stage("2026-10-05T14:00:00Z", "2026-10-05T14:40:00Z", 4)] },
      { metadata: band("nightB"), startTime: "2026-10-05T23:00:00Z", endTime: "2026-10-06T07:00:00Z", stages: [stage("2026-10-05T23:00:00Z", "2026-10-06T01:00:00Z", 4), stage("2026-10-06T01:00:00Z", "2026-10-06T03:00:00Z", 5), stage("2026-10-06T03:00:00Z", "2026-10-06T07:00:00Z", 6)] },
    ];
    // Night A's HRV: 70 ms before midnight, 40 after (the night's mean is 55).
    const HeartRateVariabilityRmssd = [
      ...["2026-10-04T23:15:00Z", "2026-10-04T23:45:00Z"].map((time, i) => ({ metadata: band(`hrv-a${i}`), time, heartRateVariabilityMillis: 70 })),
      ...["2026-10-05T01:00:00Z", "2026-10-05T03:00:00Z"].map((time, i) => ({ metadata: band(`hrv-b${i}`), time, heartRateVariabilityMillis: 40 })),
    ];
    const RespiratoryRate = [
      { metadata: band("resp-a"), time: "2026-10-04T23:10:00Z", rate: 14 },
      { metadata: band("resp-b"), time: "2026-10-05T23:10:00Z", rate: 18 },
    ];
    const SkinTemperature = [
      { metadata: band("skin-a"), startTime: "2026-10-04T23:00:00Z", endTime: "2026-10-05T07:00:00Z", baseline: { inCelsius: 34 }, deltas: [{ time: "2026-10-05T03:00:00Z", delta: { inCelsius: 0.5 } }] },
      { metadata: band("skin-b"), startTime: "2026-10-05T23:00:00Z", endTime: "2026-10-06T07:00:00Z", baseline: { inCelsius: 34 }, deltas: [{ time: "2026-10-06T03:00:00Z", delta: { inCelsius: -0.2 } }] },
    ];
    // Hourly heart-rate series, a sample a minute: 55 bpm asleep, 70 awake.
    const HeartRate: object[] = [];
    for (let h = sec("2026-10-02T00:00:00Z"); h < sec("2026-10-08T18:00:00Z"); h += 3600) {
      const samples = Array.from({ length: 60 }, (_, m) => {
        const t = h + m * 60;
        return { time: iso(t), beatsPerMinute: SleepSession.some((s) => t >= sec(s.startTime) && t < sec(s.endTime)) ? 55 : 70 };
      });
      HeartRate.push({ metadata: band(`hr-${h}`), startTime: iso(h), endTime: iso(h + 3600), samples });
    }
    const OxygenSaturation = [
      { metadata: meta("oxygen-evening", "test.oximeter"), time: "2026-10-04T23:15:00Z", percentage: 96 },
      { metadata: meta("oxygen-wake", "test.oximeter"), time: "2026-10-05T07:00:00Z", percentage: 98 },
    ];
    return { SleepSession, HeartRateVariabilityRmssd, RespiratoryRate, OxygenSaturation, SkinTemperature, HeartRate } as never;
  }

  async function profiled() {
    const store = new MemoryStore();
    await store.setProfile({ birthDate: "1999-06-01", sex: "male", maxHr: null, heightCm: 173, timeZone: TZ });
    return store;
  }
  const granted = (types: string[]) => hc.permissionState.mockResolvedValue({ granted: types, missing: [], history: true, background: true } as never);

  async function dayOf(store: InstanceType<typeof MemoryStore>, day: string) {
    const m = (await store.allMetrics()).find((x) => x.day === day);
    const sessions = (await store.allSessions()).filter((s) => s.day === day).map((s) => `${s.id}:${s.isMain ? "main" : "nap"}`).sort();
    const values = Object.fromEntries((await store.dailyValues({ from: day, to: day })).map((v) => [v.key, v.value]));
    return { hrvMs: m?.hrvMs, spo2Pct: m?.spo2Pct, respBpm: m?.respBpm, nightlyTempC: m?.nightlyTempC, tempBaselineC: m?.tempBaselineC, sessions, sedentary: values.sedentary_minutes };
  }

  it("an incremental sync keeps the night begun before its window: its first day reads as the full import left it", async () => {
    hc.readAll.mockImplementation(startTimeRead(nights()));
    granted(["SleepSession", "HeartRate", "HeartRateVariabilityRmssd", "RespiratoryRate", "OxygenSaturation", "SkinTemperature"]);
    const store = await profiled();
    await syncHealthConnect(store, { timeZone: TZ, now: new Date("2026-10-08T12:00:00Z"), historyDays: 7 });
    const full = await dayOf(store, D);
    expect(full).toMatchObject({ hrvMs: 55, spo2Pct: 97, respBpm: 14, nightlyTempC: 34.5, tempBaselineC: 34, sessions: ["nap:nap", "nightA:main"] });
    // A record written for D since the last sync: D is the window's first day.
    vi.mocked((await import("react-native-health-connect")).getChanges).mockResolvedValue(WRITTEN(D) as never);
    const r = await syncHealthConnect(store, { timeZone: TZ, now: new Date("2026-10-08T18:00:00Z"), historyDays: 7 });
    expect(r.from).toBe(D);
    expect(r.counts.full).toBeUndefined();
    // It read 40 ms (after midnight only), the next night's breathing rate, no skin temperature, the nap as the night,
    // and the night's seven hours after midnight as sedentary.
    expect(await dayOf(store, D)).toEqual(full);
    // The lead day (D − 1) caught only part of its night: none of its rows were rewritten from it.
    expect((await store.allSessions()).filter((s) => s.day === "2026-10-04")).toEqual([]);
  });

  it("a heart-rate or steps record running over midnight keeps its samples after it, also on the window's first day", async () => {
    // Half-hour-shifted series (23:30 to 00:30 crosses every midnight), and a 20-minute walk record over D's midnight.
    const HeartRate: object[] = [];
    for (let h = sec("2026-10-01T00:30:00Z"); h < sec("2026-10-08T12:00:00Z"); h += 3600) {
      HeartRate.push({ metadata: band(`hr-${h}`), startTime: iso(h), endTime: iso(h + 3600), samples: Array.from({ length: 60 }, (_, k) => ({ time: iso(h + k * 60), beatsPerMinute: 60 })) });
    }
    const Steps = [
      { metadata: band("walk-midnight"), startTime: "2026-10-04T23:50:00Z", endTime: "2026-10-05T00:10:00Z", count: 200 },
      { metadata: band("walk-morning"), startTime: "2026-10-05T10:00:00Z", endTime: "2026-10-05T10:05:00Z", count: 500 },
    ];
    hc.readAll.mockImplementation(startTimeRead({ HeartRate, Steps } as never));
    granted(["HeartRate", "Steps"]);
    const store = await profiled();
    await syncHealthConnect(store, { timeZone: TZ, now: new Date("2026-10-08T12:00:00Z"), historyDays: 7 });
    // D's first half hour came with the record begun on D − 1; the window's first day's (Oct 2) with the lead's.
    expect(await store.readHr(sec("2026-10-05T00:00:00Z"), sec("2026-10-05T00:30:00Z"))).toHaveLength(30);
    expect(await store.readHr(sec("2026-10-02T00:00:00Z"), sec("2026-10-02T00:30:00Z"))).toHaveLength(30);
    // The walk's ten minutes after midnight are D's: 100 of its steps, plus the morning's 500.
    expect((await store.readSteps(sec("2026-10-05T00:00:00Z"), sec("2026-10-05T00:10:00Z"))).map((s) => s.v)).toEqual(Array(10).fill(10));
    const steps = new Map((await store.allMetrics()).map((m) => [m.day, m.steps]));
    expect(steps.get("2026-10-04")).toBe(100);
    expect(steps.get(D)).toBe(600);
  });

  it("a period begun before the window isn't doubled by one rebuilt from its flow days", async () => {
    const female = meta("p1", FITBIT);
    const data = {
      SleepSession: [{ metadata: band("n1"), startTime: "2026-10-02T00:00:00Z", endTime: "2026-10-02T07:00:00Z", stages: [] }],
      MenstruationPeriod: [{ metadata: female, startTime: "2026-10-01T00:00:00Z", endTime: "2026-10-07T00:00:00Z" }],
      MenstruationFlow: ["01", "02", "03", "04", "05", "06"].map((d) => ({ metadata: meta(`f${d}`, FITBIT), time: `2026-10-${d}T08:00:00Z`, flow: 2 })),
    };
    hc.readAll.mockImplementation(startTimeRead(data as never));
    granted(["SleepSession", "MenstruationPeriod", "MenstruationFlow"]);
    const store = await profiled();
    const periods = async () => (await store.loggedEntries(0, 100)).filter((e) => e.type === "menstrual-period").map((e) => [e.id, e.data]);
    await syncHealthConnect(store, { timeZone: TZ, now: new Date("2026-10-08T12:00:00Z"), historyDays: 10 });
    const once = await periods();
    expect(once).toHaveLength(1);
    // The incremental sync's window starts on Oct 5 (a record written for it), inside the period: its flow days are still the period's.
    vi.mocked((await import("react-native-health-connect")).getChanges).mockResolvedValue(WRITTEN(D) as never);
    const r = await syncHealthConnect(store, { timeZone: TZ, now: new Date("2026-10-08T18:00:00Z"), historyDays: 10 });
    expect(r.from).toBe(D);
    expect(await periods()).toEqual(once);
  });

  it("syncs blood pressure records through syncHealthConnect into the store", async () => {
    const bpData = {
      BloodPressure: [
        {
          metadata: { id: "bp-sync-1", dataOrigin: "com.omronhealthcare.omronconnect" },
          time: "2026-10-06T14:30:00Z",
          systolic: { inMillimetersOfMercury: 124 },
          diastolic: { inMillimetersOfMercury: 82 },
        },
      ],
    };
    hc.readAll.mockImplementation(startTimeRead(bpData as never));
    granted(["BloodPressure"]);
    const store = await profiled();
    const res = await syncHealthConnect(store, { timeZone: TZ, now: new Date("2026-10-08T12:00:00Z"), historyDays: 7 });
    expect(res.counts.bloodPressure).toBe(1);
    const stored = await store.allBloodPressure();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      id: "bp-sync-1",
      systolicMmhg: 124,
      diastolicMmhg: 82,
      sourceApplication: "com.omronhealthcare.omronconnect",
    });
  });
});

// Bugs people reported (GitHub issues, r/Pulse), as the data that showed them, so they can't come back. An open one is an
// `it.fails` naming its issue: it passes while the bug is there and fails once it's fixed, the cue to make it a plain `it`.
describe("reported bugs", () => {
  const SAMSUNG = "com.sec.android.app.shealth";
  const GOOGLE_HEALTH = "com.google.android.apps.fitness";
  const night = (id: string, origin: string, startTime: string, endTime: string) =>
    ({ metadata: meta(id, origin, 6), startTime, endTime, stages: [{ startTime, endTime, stage: 4 }] });
  const NOW_AFTER = new Date("2026-10-08T12:00:00Z");
  const granted = (types: string[]) => hc.permissionState.mockResolvedValue({ granted: types, missing: [], history: true, background: true } as never);
  async function synced(data: Record<string, object[]>) {
    hc.readAll.mockImplementation(startTimeRead(data as never));
    granted(Object.keys(data));
    const store = new MemoryStore();
    await store.setProfile({ birthDate: "1999-06-01", sex: "male", maxHr: null, heightCm: 173, timeZone: TZ });
    await syncHealthConnect(store, { timeZone: TZ, now: NOW_AFTER, historyDays: 7 });
    return store;
  }
  const sessionsOn = async (store: InstanceType<typeof MemoryStore>, day: string) => (await store.allSessions()).filter((s) => s.day === day);
  const asleep = (xs: { asleepMin: number | null }[]) => xs.reduce((a, s) => a + (s.asleepMin ?? 0), 0);

  // Past data allowed after the first import: it stayed at 30 days, because nothing made a later sync read further back.
  it("past data allowed after a 30-day import: the next sync reads the whole window once", async () => {
    hc.permissionState.mockResolvedValue({ granted: ["Steps", "TotalCaloriesBurned", "SleepSession"], missing: [], history: false, background: true });
    const store = new MemoryStore();
    await store.setProfile({ birthDate: "1999-06-01", sex: "male", maxHr: null, heightCm: 173, timeZone: TZ });
    const capped = await syncHealthConnect(store, { timeZone: TZ, now: NOW });
    expect(capped.from).toBe("2026-09-08");
    expect(capped.warnings).toContain("history_permission_missing");

    hc.permissionState.mockResolvedValue({ granted: ["Steps", "TotalCaloriesBurned", "SleepSession"], missing: [], history: true, background: true });
    const later = new Date(NOW.getTime() + 3_600_000);
    const r = await syncHealthConnect(store, { timeZone: TZ, now: later });
    expect(r.counts).toMatchObject({ full: 1, "why:newly_granted_types": 1 });
    expect(r.counts.reimport).toBeUndefined();
    expect(r.from).toBe("2026-04-11");
    // Once: the sync after it reads nothing new.
    expect((await syncHealthConnect(store, { timeZone: TZ, now: new Date(later.getTime() + 3_600_000) })).unchanged).toBe(true);
  });

  // #6, #13: one record Health Connect refuses ("startTime must be before endTime") failed the whole import.
  it("#6 #13: a type with an unreadable record is reported and keeps what is stored; the sync still succeeds", async () => {
    const store = await staleStore();
    // Imported by this importer version (an older one is re-imported, which replaces everything by design).
    storage.set(IMPORT_STATE_KEY, JSON.stringify({ version: IMPORT_VERSION }));
    await store.upsertDailyValues([{ day: "2026-10-06", key: "distance", value: 4200 }]);
    hc.readAll.mockImplementation((async (type: string, range: { start: Date; end: Date }, opts?: { onSkipped?: (r: unknown) => void }) => {
      if (type === "Distance") {
        opts?.onSkipped?.(range);
        return [];
      }
      return (startTimeRead(fixture()) as (t: string, r: { start: Date; end: Date }) => Promise<unknown[]>)(type, range);
    }) as never);
    granted(["Steps", "TotalCaloriesBurned", "SleepSession", "Distance"]);
    const r = await syncHealthConnect(store, { timeZone: TZ, now: NOW, full: true });
    expect(r.warnings).toContain("skipped_records:Distance");
    expect((await store.getSyncState()).lastError).toBeNull();
    expect((await store.dailyValues({ from: "2026-10-06", to: "2026-10-06" })).find((v) => v.key === "distance")?.value).toBe(4200);
    expect((await store.allMetrics()).find((m) => m.day === "2026-10-06")?.steps).toBeGreaterThan(0);
  });

  // #9: a nap from a different app than the night's (Google Health beside the Fitbit band) was not imported.
  it("#9: a nap written by another app is kept beside the band's night", async () => {
    const store = await synced({
      SleepSession: [
        night("n", FITBIT, "2026-10-04T23:00:00Z", "2026-10-05T07:00:00Z"),
        night("gh-nap", GOOGLE_HEALTH, "2026-10-05T14:00:00Z", "2026-10-05T14:45:00Z"),
      ],
    });
    expect((await sessionsOn(store, "2026-10-05")).map((s) => `${s.id}:${s.isMain ? "main" : "nap"}`).sort()).toEqual(["gh-nap:nap", "n:main"]);
  });

  // #124: sync failed every morning until a full re-import.
  it("#124: an expired changes token reads the window again, stores a fresh token, and the next sync is incremental", async () => {
    const { getChanges } = await import("react-native-health-connect");
    const store = await staleStore();
    await syncHealthConnect(store, { timeZone: TZ, now: NOW });
    vi.mocked(getChanges).mockImplementation((async (req: { changesToken?: string }) =>
      req.changesToken ? { ...NO_CHANGES, changesTokenExpired: true } : { ...NO_CHANGES, nextChangesToken: "fresh" }) as never);
    const next = new Date("2026-10-08T07:00:00Z");
    const r = await syncHealthConnect(store, { timeZone: TZ, now: next });
    expect(r.counts["why:change_feed_expired_or_failed"]).toBe(1);
    expect((await store.getSyncState()).lastError).toBeNull();
    expect(storage.get("pulse.hc.changesToken")).toBe("fresh");
    vi.mocked(getChanges).mockResolvedValue(NO_CHANGES as never);
    const after = await syncHealthConnect(store, { timeZone: TZ, now: new Date("2026-10-08T08:00:00Z") });
    expect(after.unchanged).toBe(true);
  });

  it("#124: a change feed that throws twice falls back to the window read instead of failing the sync", async () => {
    const { getChanges } = await import("react-native-health-connect");
    const store = await staleStore();
    await syncHealthConnect(store, { timeZone: TZ, now: NOW });
    vi.mocked(getChanges).mockImplementation((async (req: { changesToken?: string }) => {
      if (req.changesToken) throw new Error("service busy");
      return NO_CHANGES;
    }) as never);
    const r = await syncHealthConnect(store, { timeZone: TZ, now: new Date("2026-10-08T07:00:00Z") });
    expect(r.counts.full).toBe(1);
    expect((await store.getSyncState()).lastError).toBeNull();
  });

  // #124 (the Reddit report's screenshot): overnight, the background task's read was refused, "SecurityException: Caller
  // does not have permission to read data for the following (recordType: SleepSessionRecord) from other applications",
  // and that was stored as the sync's error, so every morning opened on "Last sync failed".
  it("#124: a read Health Connect refuses in the background is not stored as a failed sync", async () => {
    const store = await staleStore();
    await syncHealthConnect(store, { timeZone: TZ, now: NOW });
    const refused = Object.assign(new Error("android.health.connect.HealthConnectException: java.lang.SecurityException: Caller does not have permission to read data for the following (recordType: class android.health.connect.datatypes.SleepSessionRecord) from other applications."), { code: "PERMISSION_ERROR" });
    hc.readAll.mockRejectedValue(refused);
    const night = new Date("2026-10-08T03:00:00Z");
    await expect(syncHealthConnect(store, { timeZone: TZ, now: night, background: true })).rejects.toThrow(BACKGROUND_REFUSED);
    expect((await store.getSyncState()).lastError).toBeNull();
    // On screen the same refusal is a real failure, and is shown.
    await expect(syncHealthConnect(store, { timeZone: TZ, now: night })).rejects.toBe(refused);
    expect((await store.getSyncState()).lastError).toContain("SecurityException");
  });

  // Sentry PULSE-MOBILE-4: Health Connect's rate limit failed syncs from the app and the task alike, stored as the error.
  it("Health Connect's rate limit is not stored as a failed sync, on screen or off", async () => {
    const store = await staleStore();
    await syncHealthConnect(store, { timeZone: TZ, now: NOW });
    hc.readAll.mockRejectedValue(new Error("java.lang.IllegalStateException: android.health.connect.HealthConnectException: API call quota exceeded, availableQuota: 0.5 requested: 1"));
    const later = new Date("2026-10-08T03:00:00Z");
    await expect(syncHealthConnect(store, { timeZone: TZ, now: later })).rejects.toThrow(RATE_LIMITED);
    await expect(syncHealthConnect(store, { timeZone: TZ, now: later, background: true })).rejects.toThrow(RATE_LIMITED);
    expect((await store.getSyncState()).lastError).toBeNull();
  });

  // Background sync that never caught up (Reddit 1yevxg3: "never syncs in the background", heart rate "179 days ago"):
  // the task ran the whole-window re-import itself, ran out of Health Connect's background quota or WorkManager's
  // 10 minutes after clearing the window, and started over every 15 minutes.
  it("a background run leaves a whole-window read to the app, and touches nothing", async () => {
    const store = await staleStore();
    const before = await store.getSyncState();
    const r = await syncHealthConnect(store, { timeZone: TZ, now: NOW, background: true });
    expect(r.warnings).toContain(FULL_READ_WAITS);
    expect(r.counts["why:importer_version"]).toBe(1);
    expect(hc.readAll).not.toHaveBeenCalled();
    expect(await store.getSyncState()).toEqual(before);
    expect(JSON.parse(storage.get(IMPORT_STATE_KEY)!).version).toBe(1);
    expect(storage.get("pulse.hc.changesToken")).toBe("old");
    expect((await store.allMetrics()).find((m) => m.day === "2026-10-04")?.steps).toBe(1150);
    // On screen the app re-imports.
    expect((await syncHealthConnect(store, { timeZone: TZ, now: NOW })).counts.reimport).toBe(1);
  });

  it("a background run reads the recent days though no night has reached Health Connect", async () => {
    const { getChanges } = await import("react-native-health-connect");
    hc.permissionState.mockResolvedValue({ granted: ["Steps", "TotalCaloriesBurned"], missing: [], history: true, background: true });
    const store = await staleStore();
    await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 7 });
    vi.mocked(getChanges).mockResolvedValue(WRITTEN("2026-10-08") as never);
    const next = new Date("2026-10-08T07:00:00Z");
    const r = await syncHealthConnect(store, { timeZone: TZ, now: next, historyDays: 7, background: true });
    expect(r.warnings).not.toContain(FULL_READ_WAITS);
    expect(r.from).toBe("2026-10-07");
    // On screen, with no night stored, the whole window is read as before.
    expect((await syncHealthConnect(store, { timeZone: TZ, now: next, historyDays: 7 })).counts["why:no_nights"]).toBe(1);
  });

  // #54: every run with a change re-read from three days before the last sync (four days and the lead), though the
  // change feed already names what was written since.
  it("#54: an incremental sync reads from the last sync's day, back to the days of the records that changed", async () => {
    const { getChanges } = await import("react-native-health-connect");
    const store = await staleStore();
    await syncHealthConnect(store, { timeZone: TZ, now: NOW, historyDays: 7 });
    const next = new Date("2026-10-08T07:00:00Z");
    vi.mocked(getChanges).mockResolvedValue(WRITTEN("2026-10-08") as never);
    expect((await syncHealthConnect(store, { timeZone: TZ, now: next, historyDays: 7 })).from).toBe("2026-10-07");
    // A record written late for an older day reaches back to it.
    vi.mocked(getChanges).mockResolvedValue(WRITTEN("2026-10-04") as never);
    expect((await syncHealthConnect(store, { timeZone: TZ, now: next, historyDays: 7 })).from).toBe("2026-10-04");
    // A stored workout moved to today: the feed gives only its new time, so its old day is read again too.
    await store.upsertExercises([{ id: "moved", day: "2026-10-05", startTs: sec("2026-10-05T08:00:00Z"), endTs: sec("2026-10-05T08:30:00Z"), type: "RUNNING", name: null, calories: null, distanceM: null }]);
    vi.mocked(getChanges).mockResolvedValue({ ...WRITTEN("2026-10-08"), upsertionChanges: [{ record: { startTime: "2026-10-08T06:00:00Z", metadata: { id: "moved" } } }] } as never);
    const moved = await syncHealthConnect(store, { timeZone: TZ, now: next, historyDays: 7 });
    expect(moved.from).toBe("2026-10-05");
  });

  // #121, synced in two goes: the band's night is stored, then the watch's longer copy arrives; the night the new mapping
  // dropped must leave the store, not stay beside the copy that replaced it.
  it("#121: a night stored earlier goes when a longer copy from another app replaces it", async () => {
    const fit = night("fit", FITBIT, "2026-10-04T23:00:00Z", "2026-10-05T07:00:00Z");
    const store = await synced({ SleepSession: [fit] });
    const sam = night("sam", SAMSUNG, "2026-10-04T23:30:00Z", "2026-10-05T08:00:00Z");
    hc.readAll.mockImplementation(startTimeRead({ SleepSession: [fit, sam] } as never));
    await syncHealthConnect(store, { timeZone: TZ, now: NOW_AFTER, full: true });
    expect((await sessionsOn(store, "2026-10-05")).map((s) => s.id)).toEqual(["sam"]);
  });

  it("keeps stored nights when sleep wasn't read (not granted, or a record it couldn't read)", async () => {
    const store = await synced({ SleepSession: [night("fit", FITBIT, "2026-10-04T23:00:00Z", "2026-10-05T07:00:00Z")] });
    hc.readAll.mockImplementation(startTimeRead({ Steps: [] } as never));
    granted(["Steps"]);
    await syncHealthConnect(store, { timeZone: TZ, now: NOW_AFTER, full: true });
    expect((await sessionsOn(store, "2026-10-05")).map((s) => s.id)).toEqual(["fit"]);
    hc.readAll.mockImplementation((async (type: string, _r: unknown, opts?: { onSkipped?: (r: unknown) => void }) => {
      if (type === "SleepSession") opts?.onSkipped?.(_r);
      return [];
    }) as never);
    granted(["SleepSession"]);
    await syncHealthConnect(store, { timeZone: TZ, now: NOW_AFTER, full: true });
    expect((await sessionsOn(store, "2026-10-05")).map((s) => s.id)).toEqual(["fit"]);
  });

  // #122: Google Health shows 23:00–02:00 and 04:00–08:00 as one broken night; Pulse made the first part a nap and the
  // night 4 hours long.
  it("#122: a night written as two sessions with a gap is one night, not a night and a nap", async () => {
    const store = await synced({
      SleepSession: [night("a", FITBIT, "2026-10-04T23:00:00Z", "2026-10-05T02:00:00Z"), night("b", FITBIT, "2026-10-05T04:00:00Z", "2026-10-05T08:00:00Z")],
    });
    const day = await sessionsOn(store, "2026-10-05");
    expect(day.filter((s) => !s.isMain)).toEqual([]);
    expect(asleep(day.filter((s) => s.isMain))).toBe(7 * 60);
  });

  // #121: a Samsung watch and a Fitbit both record the night; the second copy was stored as an 8-hour nap on top of it,
  // and screens that add naps showed 16 hours.
  it("#121: the same night from two apps counts once", async () => {
    const store = await synced({
      SleepSession: [night("fit", FITBIT, "2026-10-04T23:00:00Z", "2026-10-05T07:00:00Z"), night("sam", SAMSUNG, "2026-10-04T23:30:00Z", "2026-10-05T07:30:00Z")],
    });
    const day = await sessionsOn(store, "2026-10-05");
    expect(day.filter((s) => s.isMain)).toHaveLength(1);
    expect(asleep(day)).toBe(8 * 60);
  });

  // #73: two runs close together, the second paused for a 3-minute walk. Google Health wrote the second run's heart rate
  // to Health Connect late: the first sync saw 33 seconds of it, so its zones and strain came from those. The next sync
  // must bring the rest in and score the run again.
  it("#73: a run's heart rate written late reaches its zones and strain on the next sync", async () => {
    const { runPipeline } = await import("@/pipeline");
    const profile = { birthDate: "1999-06-01", sex: "male" as const, maxHr: null, heightCm: 173, timeZone: TZ };
    const run = (id: string, startTime: string, endTime: string) => ({ metadata: meta(id, GOOGLE_HEALTH), startTime, endTime, exerciseType: 56 });
    // 1 Hz heart rate as Fitbit writes it during a workout: one record per stretch of samples.
    const hr = (id: string, from: string, to: string, bpm: (s: number) => number) => {
      const samples = [];
      for (let t = sec(from); t < sec(to); t++) samples.push({ time: iso(t), beatsPerMinute: bpm(t) });
      return { metadata: meta(id, FITBIT, 6), startTime: from, endTime: to, samples };
    };
    const runBpm = () => 160;
    const pausedBpm = (t: number) => (t >= sec("2026-10-08T08:30:00Z") && t < sec("2026-10-08T08:33:00Z") ? 110 : 160);
    const data: Record<string, object[]> = {
      ExerciseSession: [run("run-1", "2026-10-08T07:58:00Z", "2026-10-08T08:15:00Z"), run("run-2", "2026-10-08T08:21:00Z", "2026-10-08T08:39:00Z")],
      HeartRate: [hr("hr-1", "2026-10-08T07:58:00Z", "2026-10-08T08:15:00Z", runBpm), hr("hr-2a", "2026-10-08T08:21:00Z", "2026-10-08T08:21:33Z", pausedBpm)],
    };
    const store = await synced(data);
    await store.setProfile(profile);
    await runPipeline(store, profile, { today: "2026-10-08" });
    const run2 = async () => (await store.getScores("2026-10-08"))!.activities!.find((a) => a.id === "run-2")!;
    expect((await run2()).hrCount).toBe(33);

    // The rest arrives in Health Connect after the first sync; the change feed reports it.
    data.HeartRate.push(hr("hr-2b", "2026-10-08T08:21:33Z", "2026-10-08T08:39:00Z", pausedBpm));
    hc.readAll.mockImplementation(startTimeRead(data as never));
    const { getChanges } = await import("react-native-health-connect");
    vi.mocked(getChanges).mockResolvedValue({ nextChangesToken: "tok2", upsertionChanges: [{ record: { startTime: "2026-10-08T08:21:33Z" } }], deletionChanges: [], hasMore: false, changesTokenExpired: false } as never);
    await syncHealthConnect(store, { timeZone: TZ, now: new Date("2026-10-08T12:30:00Z"), historyDays: 7 });
    await runPipeline(store, profile, { today: "2026-10-08" });

    const a = await run2();
    expect(a.hrCount).toBe(18 * 60);
    expect(a.maxHr).toBe(160);
    // The 15 minutes run in zones; the 3-minute walk in the pause sits below zone 1.
    expect(a.zoneSeconds.reduce((x, y) => x + y, 0)).toBe(15 * 60);
    expect(a.engine?.strain).toBeGreaterThan(0);
  });
});
