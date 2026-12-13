import { afterEach, describe, expect, it, vi } from "vitest";

type NativeMock = {
  authorize: ReturnType<typeof vi.fn>;
  clearToken: ReturnType<typeof vi.fn>;
  androidClient: ReturnType<typeof vi.fn>;
};

async function loadGoogle(native: NativeMock | null) {
  vi.resetModules();
  vi.doMock("expo", () => ({ requireOptionalNativeModule: () => native }));
  const auth = await import("./auth");
  const bridge = await import("../../modules/pulse-google");
  const client = await import("./client");
  return { auth, bridge, client };
}

afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock("expo");
});

describe("pulse-google bridge", () => {
  it("reads androidClient or returns null when missing or throwing", async () => {
    const native: NativeMock = {
      authorize: vi.fn(),
      clearToken: vi.fn(),
      androidClient: vi.fn(() => ({ packageName: "in.portlabs.pulse", sha1: ["AA:BB"] })),
    };
    const { bridge } = await loadGoogle(native);
    expect(bridge.googleAuthAvailable()).toBe(true);
    expect(bridge.androidClient()).toEqual({ packageName: "in.portlabs.pulse", sha1: ["AA:BB"] });

    native.androidClient.mockReturnValueOnce(null);
    expect(bridge.androidClient()).toBeNull();

    native.androidClient.mockImplementationOnce(() => {
      throw new Error("PackageManager died");
    });
    expect(bridge.androidClient()).toBeNull();
  });

  it("reports unavailable when the native module is absent", async () => {
    const { bridge } = await loadGoogle(null);
    expect(bridge.googleAuthAvailable()).toBe(false);
    expect(bridge.androidClient()).toBeNull();
    await expect(bridge.authorize(["scope"], true)).rejects.toMatchObject({ code: "UNAVAILABLE" });
    await expect(bridge.clearToken("t1")).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });
});

describe("google auth", () => {
  it("caches tokens for 50 minutes, skips null grants, and extracts native error codes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
    const native: NativeMock = {
      authorize: vi.fn(async () => ({ accessToken: "t1", scopes: [] })),
      clearToken: vi.fn(async () => {}),
      androidClient: vi.fn(),
    };
    const { auth, client } = await loadGoogle(native);

    expect(await auth.googleToken(true)).toBe("t1");
    expect(await auth.googleToken(false)).toBe("t1");
    expect(native.authorize).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(50 * 60_000);
    native.authorize.mockResolvedValueOnce({ accessToken: "t2", scopes: [] });
    expect(await auth.googleToken(false)).toBe("t2");
    expect(native.authorize).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(50 * 60_000);
    native.authorize.mockResolvedValueOnce(null);
    expect(await auth.googleToken(false)).toBeNull();
    native.authorize.mockResolvedValueOnce({ accessToken: "t3", scopes: [] });
    expect(await auth.googleToken(true)).toBe("t3");

    vi.advanceTimersByTime(50 * 60_000);
    native.authorize.mockRejectedValueOnce(Object.assign(new Error("dev"), { code: "DEVELOPER" }));
    const devErr = await auth.googleToken(true).catch((e: unknown) => e);
    expect(devErr).toBeInstanceOf(client.GoogleAuthError);
    expect(devErr).toMatchObject({ code: "DEVELOPER" });

    native.authorize.mockRejectedValueOnce(new Error("boom"));
    const boomErr = await auth.googleToken(true).catch((e: unknown) => e);
    expect(boomErr).toBeInstanceOf(client.GoogleAuthError);
    expect(boomErr).toMatchObject({ code: "FAILED" });
  });

  it("drops only a matching cached token and ignores clearToken failures", async () => {
    const native: NativeMock = {
      authorize: vi.fn(async () => ({ accessToken: "t1", scopes: [] })),
      clearToken: vi.fn(async () => {
        throw new Error("ipc failed");
      }),
      androidClient: vi.fn(),
    };
    const { auth } = await loadGoogle(native);

    expect(await auth.googleToken(true)).toBe("t1");
    await auth.dropGoogleToken("other");
    expect(native.clearToken).toHaveBeenCalledWith("other");
    expect(await auth.googleToken(false)).toBe("t1");
    expect(native.authorize).toHaveBeenCalledTimes(1);

    await auth.dropGoogleToken("t1");
    expect(native.clearToken).toHaveBeenCalledWith("t1");
    native.authorize.mockResolvedValueOnce({ accessToken: "t2", scopes: [] });
    expect(await auth.googleToken(false)).toBe("t2");
    expect(native.authorize).toHaveBeenCalledTimes(2);
  });

  it("revokes via Google's endpoint, drops the token, and handles failures", async () => {
    const native: NativeMock = {
      authorize: vi.fn(async () => ({ accessToken: "t1&x=1", scopes: [] })),
      clearToken: vi.fn(async () => {}),
      androidClient: vi.fn(),
    };
    const { auth } = await loadGoogle(native);

    const fetcher = vi.fn(async () => ({ ok: true }) as Response) as unknown as typeof fetch;
    expect(await auth.revokeGoogle(fetcher)).toBe(true);
    expect(fetcher).toHaveBeenCalledWith("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "token=t1%26x%3D1",
    });
    expect(native.clearToken).toHaveBeenCalledWith("t1&x=1");

    native.authorize.mockResolvedValueOnce({ accessToken: "t2", scopes: [] });
    const badFetch = vi.fn(async () => ({ ok: false }) as Response) as unknown as typeof fetch;
    expect(await auth.revokeGoogle(badFetch)).toBe(false);
    expect(native.clearToken).toHaveBeenCalledWith("t2");

    native.authorize.mockResolvedValueOnce({ accessToken: "t3", scopes: [] });
    const throwFetch = vi.fn(async () => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    expect(await auth.revokeGoogle(throwFetch)).toBe(false);
    expect(native.clearToken).toHaveBeenCalledWith("t3");

    native.authorize.mockResolvedValueOnce(null);
    const neverFetch = vi.fn() as unknown as typeof fetch;
    expect(await auth.revokeGoogle(neverFetch)).toBe(false);
    expect(neverFetch).not.toHaveBeenCalled();
  });
});
