import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: async (k: string) => store.get(k) ?? null, setItem: async (k: string, v: string) => void store.set(k, v) },
}));
vi.mock("react-native", () => ({ AppState: { currentState: "active", addEventListener: vi.fn() }, Platform: { OS: "android", Version: 35 }, PermissionsAndroid: { check: vi.fn(async () => true), PERMISSIONS: { BLUETOOTH_CONNECT: "c" } } }));
vi.mock("@/lib/telemetry", () => ({ report: vi.fn() }));
const air = { hasAir: vi.fn(() => true), readBattery: vi.fn() };
vi.mock("../../modules/pulse-air", () => air);

const HOUR = 60 * 60_000;

async function fresh() {
  vi.resetModules();
  return import("./airBattery");
}

describe("refreshAirBattery", () => {
  beforeEach(() => {
    store.clear();
    vi.useFakeTimers({ now: 1_000_000_000_000, toFake: ["Date"] });
    air.hasAir.mockReturnValue(true);
    air.readBattery.mockReset().mockResolvedValue({ percent: 37, charging: false });
  });

  it("reads at most once an hour, failures included, and keeps the last reading", async () => {
    const m = await fresh();
    await m.refreshAirBattery();
    expect(air.readBattery).toHaveBeenCalledTimes(1);
    expect(JSON.parse(store.get(m.KEY)!).reading).toMatchObject({ percent: 37, charging: false });

    vi.setSystemTime(Date.now() + HOUR - 1);
    await m.refreshAirBattery();
    expect(air.readBattery).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + 1);
    air.readBattery.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "TIMEOUT" }));
    await m.refreshAirBattery();
    expect(air.readBattery).toHaveBeenCalledTimes(2);
    expect(JSON.parse(store.get(m.KEY)!).reading.percent).toBe(37);

    // A restart reads the saved try time: still throttled.
    const again = await fresh();
    await again.refreshAirBattery();
    expect(air.readBattery).toHaveBeenCalledTimes(2);
  });

  it("never tries, or counts a try, without a paired Fitbit Air", async () => {
    air.hasAir.mockReturnValue(false);
    const m = await fresh();
    await m.refreshAirBattery();
    expect(air.readBattery).not.toHaveBeenCalled();
    expect(store.has(m.KEY)).toBe(false);
  });

  it("remembers when the band was last seen charging, across later readings", async () => {
    const m = await fresh();
    const charged = () => JSON.parse(store.get(m.KEY)!).chargedAt;
    await m.refreshAirBattery(); // 37%, not charging, nothing before it
    expect(charged()).toBeUndefined();

    vi.setSystemTime(Date.now() + HOUR);
    air.readBattery.mockResolvedValueOnce({ percent: 60, charging: true });
    await m.refreshAirBattery();
    const seen = Date.now();
    expect(charged()).toBe(seen);

    vi.setSystemTime(Date.now() + HOUR);
    air.readBattery.mockResolvedValueOnce({ percent: 58, charging: false });
    await m.refreshAirBattery();
    expect(charged()).toBe(seen);
  });

  it("counts a rise between readings as a charge, not a 1-2 point wobble", async () => {
    const { chargeSeen } = await fresh();
    const prev = { percent: 40, charging: false, at: 0 };
    expect(chargeSeen(prev, { percent: 42, charging: null, at: 1 })).toBeNull();
    expect(chargeSeen(prev, { percent: 43, charging: null, at: 1 })).toEqual({ at: 1, after: 0 });
    expect(chargeSeen(null, { percent: 90, charging: false, at: 1 })).toBeNull();
    expect(chargeSeen(prev, { percent: 41, charging: true, at: 1 })).toEqual({ at: 1, after: null });
  });

  it("keeps an evening charge's time when the next morning's reading is higher than the last charging one", async () => {
    const m = await fresh();
    const saved = () => JSON.parse(store.get(m.KEY)!);
    air.readBattery.mockResolvedValueOnce({ percent: 70, charging: true });
    await m.refreshAirBattery(); // 8 PM, on the charger
    const evening = Date.now();

    vi.setSystemTime(Date.now() + 9 * HOUR); // 5 AM: off the charger since about 8:30, fuller than at 8 PM
    air.readBattery.mockResolvedValueOnce({ percent: 95, charging: false });
    await m.refreshAirBattery();
    expect(saved()).toMatchObject({ chargedAt: evening, chargedAfter: null });
  });

  it("dates a charge Pulse never saw to the gap between the two readings", async () => {
    const m = await fresh();
    await m.refreshAirBattery(); // 37%, not charging
    const before = Date.now();
    vi.setSystemTime(Date.now() + 9 * HOUR);
    air.readBattery.mockResolvedValueOnce({ percent: 95, charging: false });
    await m.refreshAirBattery();
    expect(JSON.parse(store.get(m.KEY)!)).toMatchObject({ chargedAt: Date.now(), chargedAfter: before });
  });

  it("shows a reading for 12 hours", async () => {
    const { shownBattery, SHOW_FOR_MS } = await fresh();
    const r = { percent: 50, charging: null, at: 0 };
    expect(shownBattery(r, SHOW_FOR_MS - 1)).toBe(r);
    expect(shownBattery(r, SHOW_FOR_MS)).toBeNull();
  });
});

describe("dueForRead", () => {
  it("paces reads by the caller's interval: hourly by default, minutes while Pulse is open", async () => {
    const { dueForRead, LIVE_EVERY_MS } = await fresh();
    const s = { reading: null, triedAt: 0 };
    expect(dueForRead(s, 6 * 60_000)).toBe(false);
    expect(dueForRead(s, 6 * 60_000, LIVE_EVERY_MS)).toBe(true);
    expect(dueForRead(s, HOUR)).toBe(true);
  });
});
