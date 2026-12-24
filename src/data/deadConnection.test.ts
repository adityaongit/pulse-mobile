import { describe, expect, it, vi } from "vitest";
import { isBusy, isDeadConnection, retryWhileBusy } from "./deadConnection";

describe("isDeadConnection", () => {
  it("recognises the dead-handle errors seen on the phone, and nothing else", () => {
    expect(isDeadConnection(new Error("Call to function 'NativeDatabase.prepareAsync' has been rejected.\n→ Caused by: java.lang.NullPointerException: java.lang.NullPointerException"))).toBe(true);
    expect(isDeadConnection(new Error("Call to function 'NativeStatement.runAsync' has been rejected. AccessClosedResourceException"))).toBe(true);
    expect(isDeadConnection(new Error("UNIQUE constraint failed: daily_metrics.day"))).toBe(false);
    expect(isDeadConnection(new Error("Health Connect is not available"))).toBe(false);
    expect(isDeadConnection("NativeDatabase closed")).toBe(true);
    // expo-sqlite wraps every SQL error as a rejected call: the connection is fine (Sentry PULSE-MOBILE-K, -18).
    expect(isDeadConnection(new Error("Call to function 'NativeStatement.runAsync' has been rejected.\n→ Caused by: Error code : UNIQUE constraint failed: daily_metrics.day"))).toBe(false);
  });

  it("treats a lock held by another connection as busy, not dead (#139)", () => {
    const locked = new Error("Call to function 'NativeDatabase.execAsync' has been rejected.\n→ Caused by: database is locked");
    expect(isBusy(locked)).toBe(true);
    expect(isDeadConnection(locked)).toBe(false);
    expect(isBusy(new Error("SQLITE_BUSY: database is locked"))).toBe(true);
    expect(isBusy(new Error("Call to function 'NativeDatabase.prepareAsync' has been rejected.\n→ Caused by: java.lang.NullPointerException"))).toBe(false);
  });
});

describe("retryWhileBusy", () => {
  const locked = () => new Error("Call to function 'NativeDatabase.execAsync' has been rejected.\n→ Caused by: database is locked");
  const wait = vi.fn(async (_ms: number) => {});

  it("waits out a lock and returns once the database is free", async () => {
    let calls = 0;
    const open = async () => (++calls < 3 ? Promise.reject(locked()) : "store");
    await expect(retryWhileBusy(open, [1, 2, 4], wait)).resolves.toBe("store");
    expect(calls).toBe(3);
    expect(wait.mock.calls.map(([ms]) => ms)).toEqual([1, 2]);
  });

  it("throws the busy error after the last try, and any other error at once", async () => {
    let calls = 0;
    await expect(retryWhileBusy(async () => { calls++; throw locked(); }, [1, 2], wait)).rejects.toThrow("database is locked");
    expect(calls).toBe(3);
    calls = 0;
    await expect(retryWhileBusy(async () => { calls++; throw new Error("disk I/O error"); }, [1, 2], wait)).rejects.toThrow("disk I/O error");
    expect(calls).toBe(1);
  });
});
