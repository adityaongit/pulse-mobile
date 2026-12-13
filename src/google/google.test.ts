import { describe, expect, it } from "vitest";
import { openMemoryStore } from "@/data/memory";
import { authProblem, createClient, GoogleAuthError, problemOf, type GoogleDeps } from "./client";
import { ECG_RESULTS, mapEcg, mapIrn } from "./records";
import { OVERLAP_S, syncGoogleHealth } from "./sync";
import { decodeWaveform, encodeWaveform } from "./waveform";

const TZ = "Asia/Bangkok";

/** The data type guide's example reading, with a short trace. */
const ecgPoint = (id: string, start: string, extra: Record<string, unknown> = {}) => ({
  name: `users/me/dataTypes/electrocardiogram/dataPoints/${id}`,
  dataSource: { recordingMethod: "ACTIVELY_MEASURED" },
  electrocardiogram: {
    interval: { startTime: start, startUtcOffset: "25200s", endTime: new Date(Date.parse(start) + 30_000).toISOString(), endUtcOffset: "25200s" },
    resultClassification: "NORMAL_SINUS_RHYTHM",
    beatsPerMinuteAvg: "70",
    samplingFrequencyHertz: 250,
    millivoltsScalingFactor: 1000,
    leadNumber: 1,
    waveformSamples: [-12, -8, 4, 950, -300, 32767, -32768],
    ...extra,
  },
});
const irnPoint = (id: string, start: string) => ({
  name: `users/me/dataTypes/irregular-rhythm-notification/dataPoints/${id}`,
  irregularRhythmNotification: {
    interval: { startTime: start, endTime: new Date(Date.parse(start) + 3600_000).toISOString() },
    alertWindows: [
      { startTime: new Date(Date.parse(start) + 600_000).toISOString(), endTime: new Date(Date.parse(start) + 900_000).toISOString(), positive: true, heartBeats: [{ physicalTime: new Date(Date.parse(start) + 601_000).toISOString(), beatsPerMinute: 112 }, { physicalTime: new Date(Date.parse(start) + 600_500).toISOString(), beatsPerMinute: "96" }] },
      { startTime: start, endTime: new Date(Date.parse(start) + 300_000).toISOString(), positive: true, heartBeats: [] },
    ],
  },
});

describe("waveform", () => {
  it("round-trips Int16 samples and refuses what doesn't fit", () => {
    const xs = [0, 1, -1, 255, 256, -256, 32767, -32768, 1234, -4321];
    for (let n = 0; n <= xs.length; n++) expect(Array.from(decodeWaveform(encodeWaveform(xs.slice(0, n))!)!)).toEqual(xs.slice(0, n));
    expect(encodeWaveform([1, 40000])).toBeNull();
    expect(encodeWaveform([1.5])).toBeNull();
    expect(decodeWaveform("@@@@")).toBeNull();
  });
});

describe("records", () => {
  it("maps an ECG reading with its trace, local day and own id", () => {
    const { rows, rejected } = mapEcg([ecgPoint("abc", "2026-11-30T20:15:00Z")], TZ);
    expect(rejected).toBe(0);
    expect(rows[0]).toMatchObject({ id: "ecg:abc", kind: "ecg", ts: Date.parse("2026-11-30T20:15:00Z") / 1000, day: "2026-12-01" });
    expect(rows[0].data).toMatchObject({ result: "NORMAL_SINUS_RHYTHM", avgBpm: 70, hz: 250, scale: 1000, lead: 1, endTs: Date.parse("2026-11-30T20:15:30Z") / 1000 });
    expect(Array.from(decodeWaveform(rows[0].data.waveform as string)!)).toEqual([-12, -8, 4, 950, -300, 32767, -32768]);
  });

  it("keeps every result code, reads SINUS_RHYTHM as normal, drops a trace it can't keep and a reading without a time", () => {
    const points = ECG_RESULTS.map((r, i) => ecgPoint(`r${i}`, `2026-11-0${(i % 8) + 1}T08:00:00Z`, { resultClassification: r }));
    expect(mapEcg(points, TZ).rows.map((r) => r.data.result)).toEqual([...ECG_RESULTS]);
    const odd = mapEcg([ecgPoint("s", "2026-11-01T08:00:00Z", { resultClassification: "SINUS_RHYTHM", waveformSamples: [1, 99999], beatsPerMinuteAvg: "abc" }), { electrocardiogram: { resultClassification: "INCONCLUSIVE" } }, null], TZ);
    expect(odd.rejected).toBe(2);
    expect(odd.rows[0].data).toEqual({ result: "NORMAL_SINUS_RHYTHM", avgBpm: null, endTs: Date.parse("2026-11-01T08:00:30Z") / 1000 });
  });

  it("maps a notification's alert windows in time order with their beats", () => {
    const { rows } = mapIrn([irnPoint("n1", "2026-11-30T18:00:00Z"), { irregularRhythmNotification: { alertWindows: [] } }], TZ);
    expect(rows).toHaveLength(1);
    const w = rows[0].data.alertWindows as { start: number; beats: { t: number; bpm: number }[] }[];
    expect(rows[0]).toMatchObject({ id: "irn:n1", kind: "irn", day: "2026-12-01" });
    expect(w.map((x) => x.start)).toEqual([Date.parse("2026-11-30T18:00:00Z") / 1000, Date.parse("2026-11-30T18:10:00Z") / 1000]);
    expect(w[1].beats.map((b) => b.bpm)).toEqual([96, 112]);
    expect(rows[0].data.endTs).toBe(Date.parse("2026-11-30T19:00:00Z") / 1000);
  });
});

type Call = { url: string; auth: string };
/** A scripted API: each answer is [status, body]; calls are recorded. */
function scripted(answers: [number, unknown][], tokens: (string | null)[] = ["t1", "t2", "t3"]) {
  const calls: Call[] = [];
  const dropped: string[] = [];
  const slept: number[] = [];
  const asks: boolean[] = [];
  let ti = 0;
  const deps: GoogleDeps = {
    fetch: (async (url: string, init?: RequestInit) => {
      calls.push({ url, auth: (init?.headers as Record<string, string>).Authorization });
      const [status, body] = answers.shift() ?? [500, null];
      return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
    }) as typeof fetch,
    token: async (ask) => {
      asks.push(ask);
      return tokens[Math.min(ti++, tokens.length - 1)] ?? null;
    },
    drop: async (t) => void dropped.push(t),
    sleep: async (ms) => void slept.push(ms),
    random: () => 0.5,
  };
  return { deps, calls, dropped, slept, asks };
}

describe("client", () => {
  it("follows nextPageToken and sends the filter", async () => {
    const s = scripted([
      [200, { dataPoints: [1, 2], nextPageToken: "p2" }],
      [200, { dataPoints: [3] }],
    ]);
    const xs = await createClient(s.deps, false).list("electrocardiogram", 'electrocardiogram.interval.start_time >= "2026-01-01T00:00:00Z"');
    expect(xs).toEqual([1, 2, 3]);
    expect(s.calls[0].url).toBe("https://health.googleapis.com/v4/users/me/dataTypes/electrocardiogram/dataPoints?pageSize=50&filter=electrocardiogram.interval.start_time%20%3E%3D%20%222026-01-01T00%3A00%3A00Z%22");
    expect(s.calls[1].url).toContain("pageToken=p2");
    expect(s.calls.map((c) => c.auth)).toEqual(["Bearer t1", "Bearer t1"]);
  });

  it("drops a refused token and retries once with the same interactive flag, then asks for consent", async () => {
    const s = scripted([
      [401, null],
      [200, { ok: 1 }],
    ]);
    expect(await createClient(s.deps, false).get("users/me/identity")).toEqual({ ok: 1 });
    expect(s.dropped).toEqual(["t1"]);
    expect(s.asks).toEqual([false, false]);
    expect(s.calls.map((c) => c.auth)).toEqual(["Bearer t1", "Bearer t2"]);
    const interactive = scripted([
      [401, null],
      [200, { ok: 1 }],
    ]);
    expect(await createClient(interactive.deps, true).get("users/me/identity")).toEqual({ ok: 1 });
    expect(interactive.dropped).toEqual(["t1"]);
    expect(interactive.asks).toEqual([true, true]);
    const twice = scripted([
      [401, null],
      [401, null],
    ]);
    await expect(createClient(twice.deps, false).get("users/me/identity")).rejects.toMatchObject({ problem: "consent", status: 401 });
    await expect(createClient(scripted([], [null]).deps, false).get("x")).rejects.toMatchObject({ problem: "consent" });
  });

  it("reports a network error when a 200 response isn't valid JSON", async () => {
    const badJson: GoogleDeps = {
      ...scripted([]).deps,
      fetch: (async () => ({ ok: true, status: 200, json: async () => Promise.reject(new SyntaxError("Unexpected token <")) }) as unknown as Response) as typeof fetch,
    };
    await expect(createClient(badJson, false).get("users/me/identity")).rejects.toMatchObject({ problem: "network", status: null });
    expect(await syncGoogleHealth(openMemoryStore(), badJson, { interactive: false, timeZone: TZ, lastFetchedAt: null, checkIdentity: true })).toEqual({ ok: false, problem: "network", status: null, stage: "identity", authCode: null });
  });

  it("drops a token refused for missing scopes or an unlinked account, not for other errors", async () => {
    const scope = scripted([[403, { error: { details: [{ reason: "MISSING_OAUTH_SCOPE" }] } }]]);
    await expect(createClient(scope.deps, true).get("x")).rejects.toMatchObject({ problem: "scope", status: 403 });
    expect(scope.dropped).toEqual(["t1"]);

    const unlinked = scripted([[400, { error: { status: "FAILED_PRECONDITION", details: [{ reason: "ACCOUNT_NOT_LINKED" }] } }]]);
    await expect(createClient(unlinked.deps, true).get("x")).rejects.toMatchObject({ problem: "not_linked", status: 400 });
    expect(unlinked.dropped).toEqual(["t1"]);

    const legacy = scripted([[403, { error: { message: "Could not mint UberMint from GaiaMint" } }]]);
    await expect(createClient(legacy.deps, true).get("x")).rejects.toMatchObject({ problem: "not_linked", status: 403 });
    expect(legacy.dropped).toEqual(["t1"]);

    const apiOff = scripted([[403, { error: { details: [{ reason: "SERVICE_DISABLED" }] } }]]);
    await expect(createClient(apiOff.deps, true).get("x")).rejects.toMatchObject({ problem: "api_off", status: 403 });
    expect(apiOff.dropped).toEqual([]);

    const serverErr = scripted([[500, null]]);
    await expect(createClient(serverErr.deps, true).get("x")).rejects.toMatchObject({ problem: "server", status: 500 });
    expect(serverErr.dropped).toEqual([]);
  });

  it("backs off on 429 three times with jitter, then gives up", async () => {
    const s = scripted([
      [429, null],
      [429, null],
      [200, { dataPoints: [] }],
    ]);
    expect(await createClient(s.deps, false).list("electrocardiogram", undefined)).toEqual([]);
    expect(s.slept).toEqual([500, 1000]);
    const worn = scripted([
      [429, null],
      [429, null],
      [429, null],
      [429, null],
    ]);
    await expect(createClient(worn.deps, false).get("x")).rejects.toMatchObject({ problem: "rate_limited" });
    expect(worn.slept).toEqual([500, 1000, 2000]);
  });

  it("names each refusal", () => {
    expect(problemOf(400, { error: { status: "FAILED_PRECONDITION", details: [{ reason: "ACCOUNT_NOT_LINKED" }] } })).toBe("not_linked");
    expect(problemOf(403, { error: { status: "PERMISSION_DENIED", details: [{ reason: "MISSING_OAUTH_SCOPE" }] } })).toBe("scope");
    expect(problemOf(403, { error: { message: "Could not mint UberMint from GaiaMint" } })).toBe("not_linked");
    expect([problemOf(500, null), problemOf(503, null), problemOf(400, { error: { status: "INVALID_ARGUMENT" } })]).toEqual(["server", "server", "failed"]);
  });

  it("tells an API that is off in the client's project or another 403 from a missing scope", () => {
    const off = "Google Health API has not been used in project 1234 before or it is disabled. Enable it by visiting the console then retry.";
    expect(problemOf(403, { error: { status: "PERMISSION_DENIED", details: [{ reason: "SERVICE_DISABLED" }] } })).toBe("api_off");
    expect(problemOf(403, { error: { status: "PERMISSION_DENIED", message: off } })).toBe("api_off");
    expect(problemOf(403, { error: { status: "PERMISSION_DENIED", details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }] } })).toBe("scope");
    expect(problemOf(403, null)).toBe("failed");
    expect(problemOf(403, { error: { status: "PERMISSION_DENIED", details: [{ reason: "BILLING_DISABLED" }] } })).toBe("failed");
    expect(problemOf(403, { error: { details: "bad" } })).toBe("scope");
    expect(problemOf(403, { error: { status: "PERMISSION_DENIED" } })).toBe("scope");
  });

  it("names what the phone's authorization codes mean", () => {
    expect(["CANCELLED", "UNAVAILABLE", "NETWORK", "DEVELOPER", "BUSY", "FAILED", "SOMETHING_NEW"].map(authProblem)).toEqual(["cancelled", "unavailable", "network", "setup", "failed", "failed", "failed"]);
  });
});

describe("syncGoogleHealth", () => {
  it("reads the whole history first, upserts, and a repeat changes nothing", async () => {
    const store = openMemoryStore();
    const answers: [number, unknown][] = [
      [200, { name: "users/me/identity", healthUserId: "h" }],
      [200, { dataPoints: [ecgPoint("a", "2026-11-30T20:15:00Z")] }],
      [200, { dataPoints: [irnPoint("n", "2026-11-29T18:00:00Z")] }],
    ];
    const s = scripted([...answers]);
    const r = await syncGoogleHealth(store, s.deps, { interactive: true, timeZone: TZ, lastFetchedAt: null, checkIdentity: true });
    expect(r).toEqual({ ok: true, ecg: 1, irn: 1, rejected: 0 });
    expect(s.calls.map((c) => c.url.split("?")[0].split("/v4/")[1])).toEqual(["users/me/identity", "users/me/dataTypes/electrocardiogram/dataPoints", "users/me/dataTypes/irregular-rhythm-notification/dataPoints"]);
    expect(s.calls.some((c) => c.url.includes("filter="))).toBe(false);
    const before = await store.healthRecords();
    await syncGoogleHealth(store, scripted([...answers]).deps, { interactive: false, timeZone: TZ, lastFetchedAt: null, checkIdentity: true });
    expect(await store.healthRecords()).toEqual(before);
    expect(before.map((x) => x.id).sort()).toEqual(["ecg:a", "irn:n"]);
  });

  it("reads from 30 days before the last fetch, and drops a filter the API refuses", async () => {
    const last = Date.parse("2026-12-10T00:00:00Z") / 1000;
    const s = scripted([
      [200, { dataPoints: [] }],
      [400, { error: { status: "INVALID_ARGUMENT" } }],
      [200, { dataPoints: [] }],
    ]);
    const r = await syncGoogleHealth(openMemoryStore(), s.deps, { interactive: false, timeZone: TZ, lastFetchedAt: last, checkIdentity: false });
    expect(r).toEqual({ ok: true, ecg: 0, irn: 0, rejected: 0 });
    expect(decodeURIComponent(s.calls[0].url)).toContain(`electrocardiogram.interval.start_time >= "${new Date((last - OVERLAP_S) * 1000).toISOString().replace(".000", "")}"`);
    expect(decodeURIComponent(s.calls[1].url)).toContain('irregular_rhythm_notification.interval.civil_start_time >= "2026-11-10"');
    expect(s.calls[2].url).not.toContain("filter=");
  });

  it("reports where and why it stopped", async () => {
    const unlinked = scripted([[400, { error: { status: "FAILED_PRECONDITION", details: [{ reason: "ACCOUNT_NOT_LINKED" }] } }]]);
    expect(await syncGoogleHealth(openMemoryStore(), unlinked.deps, { interactive: true, timeZone: TZ, lastFetchedAt: null, checkIdentity: true })).toEqual({ ok: false, problem: "not_linked", status: 400, stage: "identity", authCode: null });
    const scope = scripted([
      [200, { dataPoints: [] }],
      [403, { error: { details: [{ reason: "MISSING_OAUTH_SCOPE" }] } }],
    ]);
    expect(await syncGoogleHealth(openMemoryStore(), scope.deps, { interactive: false, timeZone: TZ, lastFetchedAt: null, checkIdentity: false })).toMatchObject({ ok: false, problem: "scope", stage: "irregular-rhythm-notification" });
    const cancelled: GoogleDeps = { ...scripted([]).deps, token: async () => Promise.reject(new GoogleAuthError("CANCELLED")) };
    expect(await syncGoogleHealth(openMemoryStore(), cancelled, { interactive: true, timeZone: TZ, lastFetchedAt: null, checkIdentity: true })).toEqual({ ok: false, problem: "cancelled", status: null, stage: "identity", authCode: "CANCELLED" });
    const unknownBuild: GoogleDeps = { ...scripted([]).deps, token: async () => Promise.reject(new GoogleAuthError("DEVELOPER")) };
    expect(await syncGoogleHealth(openMemoryStore(), unknownBuild, { interactive: true, timeZone: TZ, lastFetchedAt: null, checkIdentity: true })).toEqual({ ok: false, problem: "setup", status: null, stage: "identity", authCode: "DEVELOPER" });
  });
});
