// The Google Health connection's state around a clear of the store: a fetch under way finishes before the clear, the
// next fetch reads the whole history again, and a disconnect stops the quiet fetch. A first connection that failed
// keeps its reason for Settings. No phone: the fetch is a fake.
import { describe, expect, it, vi } from "vitest";
import { MemoryStore } from "@/data/memory";
import type { GoogleSyncResult } from "@/google/sync";

const fake = vi.hoisted(() => ({
  storage: new Map([["pulse.google", JSON.stringify({ connected: true, lastFetchedAt: 1_000_000, problem: null, counts: { ecg: 2, irn: 1 } })]]),
  sync: vi.fn<() => Promise<GoogleSyncResult>>(),
  revoke: vi.fn(async () => true),
  report: vi.fn(),
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: async (k: string) => fake.storage.get(k) ?? null, setItem: async (k: string, v: string) => void fake.storage.set(k, v) },
}));
vi.mock("../../modules/pulse-google", () => ({ googleAuthAvailable: () => true, androidClient: () => null }));
vi.mock("@/google/auth", () => ({ googleDeps: () => ({}), revokeGoogle: fake.revoke }));
vi.mock("@/google/sync", () => ({ syncGoogleHealth: fake.sync }));
vi.mock("@/lib/telemetry", () => ({ report: fake.report }));

const { connectGoogle, disconnectGoogle, forgetGoogleRecords, googleStatus, refreshGoogle } = await import("./google");
const OK: GoogleSyncResult = { ok: true, ecg: 1, irn: 0, rejected: 0 };
const sinceOf = (call: number) => (fake.sync.mock.calls[call] as unknown[])[2];

describe("Google Health around a clear", () => {
  it("lets a fetch under way finish before the clear, then reads the whole history again", async () => {
    let finish = () => {};
    fake.sync.mockImplementationOnce(() => new Promise((done) => (finish = () => done(OK))));
    const fetching = refreshGoogle(new MemoryStore(), "UTC");
    await vi.waitFor(() => expect(fake.sync).toHaveBeenCalledTimes(1));
    expect(sinceOf(0)).toMatchObject({ lastFetchedAt: 1_000_000 });

    let forgot = false;
    const forgetting = forgetGoogleRecords().then(() => (forgot = true));
    await new Promise((r) => setTimeout(r, 10));
    expect(forgot).toBe(false);
    finish();
    await forgetting;
    expect(await fetching).toBe(true);

    fake.sync.mockResolvedValueOnce(OK);
    await refreshGoogle(new MemoryStore(), "UTC");
    expect(sinceOf(1)).toMatchObject({ lastFetchedAt: null, checkIdentity: false });
  });

  it("fetches nothing more once disconnected", async () => {
    expect(await disconnectGoogle()).toEqual({ revoked: true });
    const calls = fake.sync.mock.calls.length;
    expect(await refreshGoogle(new MemoryStore(), "UTC")).toBe(false);
    expect(fake.sync.mock.calls.length).toBe(calls);
    expect(JSON.parse(fake.storage.get("pulse.google")!)).toMatchObject({ connected: false, lastFetchedAt: null });
  });

  it("keeps why a first connection failed in memory only, still disconnected, until one succeeds", async () => {
    await disconnectGoogle();
    fake.report.mockClear();

    // Google's "Access blocked" page ends as a closed consent screen: Settings needs the reason this session,
    // without persisting a permanent warning across restarts or reporting a cancel to telemetry.
    fake.sync.mockResolvedValueOnce({ ok: false, problem: "cancelled", status: null, stage: "identity", authCode: "CANCELLED" });
    await connectGoogle(new MemoryStore(), "UTC");
    expect(googleStatus()).toMatchObject({ connected: false, problem: "cancelled" });
    expect(JSON.parse(fake.storage.get("pulse.google")!)).toMatchObject({ connected: false, problem: null });
    expect(fake.report).not.toHaveBeenCalled();
    expect(await refreshGoogle(new MemoryStore(), "UTC")).toBe(false);

    fake.sync.mockResolvedValueOnce({ ok: false, problem: "setup", status: null, stage: "identity", authCode: "DEVELOPER" });
    await connectGoogle(new MemoryStore(), "UTC");
    expect(googleStatus()).toMatchObject({ connected: false, problem: "setup" });
    expect(JSON.parse(fake.storage.get("pulse.google")!)).toMatchObject({ connected: false, problem: null });
    expect(fake.report).toHaveBeenCalledWith("google.auth.failed", { reason: "DEVELOPER" });

    fake.sync.mockResolvedValueOnce(OK);
    await connectGoogle(new MemoryStore(), "UTC");
    expect(googleStatus()).toMatchObject({ connected: true, problem: null, counts: { ecg: 1, irn: 0 } });
    expect(JSON.parse(fake.storage.get("pulse.google")!)).toMatchObject({ connected: true, problem: null, counts: { ecg: 1, irn: 0 } });
  });

  it("drops a stale disconnected problem stored on disk when loading", async () => {
    fake.storage.set("pulse.google", JSON.stringify({ connected: false, lastFetchedAt: null, problem: "cancelled", counts: null }));
    vi.resetModules();
    const fresh = await import("./google");
    expect(await fresh.syncGoogleNow(new MemoryStore(), "UTC")).toBeNull();
    expect(fresh.googleStatus()).toMatchObject({ connected: false, problem: null });
  });
});
