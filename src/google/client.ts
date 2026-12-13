// The Google Health API (v4) over HTTPS with a Bearer token from the phone (modules/pulse-google). One request at a
// time; a refused token is dropped and asked for again once, a rate limit waits and retries, and every failure maps to a
// problem the Settings row can explain. Nothing here logs a token, a URL or a value. docs/google-health-api.md.
export const API = "https://health.googleapis.com/v4";

/**
 * consent: no usable token (never granted, or the grant lapsed); scope: a scope is missing; not_linked: the Google
 * account has no Google Health profile (or a Fitbit account not yet migrated); setup: Google doesn't know this build (no
 * Android OAuth client for its package name and SHA-1); api_off: the Google Health API isn't enabled in the OAuth
 * client's Cloud project; rate_limited, network, server: try later; unavailable: no native module or no activity;
 * cancelled: the consent screen closed without consent (the owner's choice, or Google's "Access blocked" page);
 * failed: anything else.
 */
export type GoogleProblem = "consent" | "scope" | "not_linked" | "setup" | "api_off" | "rate_limited" | "network" | "server" | "unavailable" | "cancelled" | "failed";

export class GoogleError extends Error {
  constructor(
    readonly problem: GoogleProblem,
    readonly status: number | null = null,
  ) {
    super(problem);
  }
}

/** The phone couldn't give a token: `code` is the native module's (CANCELLED, UNAVAILABLE, BUSY, NETWORK, DEVELOPER, FAILED). */
export class GoogleAuthError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const AUTH_PROBLEMS: Record<string, GoogleProblem> = { CANCELLED: "cancelled", UNAVAILABLE: "unavailable", NETWORK: "network", DEVELOPER: "setup" };
/** The problem a native authorization code means. */
export const authProblem = (code: string): GoogleProblem => AUTH_PROBLEMS[code] ?? "failed";

export type GoogleDeps = {
  fetch: typeof fetch;
  /**
   * A token: cached, or from Play services (`interactive` may open the consent screen); null when consent is needed.
   * Throws GoogleAuthError when the phone can't give one.
   */
  token: (interactive: boolean) => Promise<string | null>;
  /** Drops a refused token so the next `token` call mints a new one. */
  drop: (token: string) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
};

const RETRIES_429 = 3;

type ApiError = { error?: { code?: number; status?: string; message?: string; details?: { reason?: string }[] } };

/** What an error response means for the owner. */
export function problemOf(status: number, body: unknown): GoogleProblem {
  const e = (body as ApiError | null)?.error;
  const details = Array.isArray(e?.details) ? e.details : [];
  const reasons = details.map((d) => d?.reason).filter((r): r is string => typeof r === "string" && r.length > 0);
  if (reasons.includes("ACCOUNT_NOT_LINKED") || (status === 400 && e?.status === "FAILED_PRECONDITION")) return "not_linked";
  if (status === 401) return "consent";
  // The token's Cloud project (the one holding the Android OAuth client) hasn't enabled the Google Health API.
  if (status === 403 && (reasons.includes("SERVICE_DISABLED") || /has not been used in project/.test(e?.message ?? ""))) return "api_off";
  // A legacy Fitbit account that consented before migrating to a Google Health profile.
  if (status === 403 && /UberMint|GaiaMint/.test(e?.message ?? "")) return "not_linked";
  if (status === 403) return !e || (reasons.length > 0 && !reasons.some((r) => /SCOPE/i.test(r))) ? "failed" : "scope";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server";
  return "failed";
}

/** A client for one sync: it holds the token it was given until the API refuses it. */
export function createClient(deps: GoogleDeps, interactive: boolean) {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = deps.random ?? Math.random;
  let token: string | null = null;

  const auth = async (ask: boolean) => {
    token = await deps.token(ask);
    if (!token) throw new GoogleError("consent");
    return token;
  };

  /** GET `path` (under /v4) with `query`; the parsed JSON. Throws GoogleError. */
  async function get(path: string, query: Record<string, string | undefined> = {}): Promise<unknown> {
    const qs = Object.entries(query)
      .filter(([, v]) => v !== undefined && v !== "")
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v!)}`)
      .join("&");
    const url = `${API}/${path}${qs ? `?${qs}` : ""}`;
    let refreshed = false;
    let limited = 0;
    for (;;) {
      const bearer = token ?? (await auth(interactive));
      let res: Response;
      try {
        res = await deps.fetch(url, { headers: { Authorization: `Bearer ${bearer}`, Accept: "application/json" } });
      } catch {
        throw new GoogleError("network");
      }
      if (res.ok) {
        return res.json().catch(() => {
          throw new GoogleError("network");
        });
      }
      const body = await res.json().catch(() => null);
      if (res.status === 401 && !refreshed) {
        refreshed = true;
        await deps.drop(bearer).catch(() => {});
        token = null;
        await auth(interactive);
        continue;
      }
      if (res.status === 429 && limited < RETRIES_429) {
        limited += 1;
        // Exponential backoff with full jitter: up to 1 s, 2 s, 4 s.
        await sleep(Math.round(random() * 1000 * 2 ** (limited - 1)));
        continue;
      }
      const problem = problemOf(res.status, body);
      if (problem === "scope" || problem === "not_linked") {
        await deps.drop(bearer).catch(() => {});
        token = null;
      }
      throw new GoogleError(problem, res.status);
    }
  }

  /** Every data point of `dataType` (newest first, as the API orders them), following `nextPageToken`. */
  async function list(dataType: string, filter: string | undefined, opts: { pageSize?: number; maxPages?: number } = {}): Promise<unknown[]> {
    const out: unknown[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < (opts.maxPages ?? 40); page++) {
      const r = (await get(`users/me/dataTypes/${dataType}/dataPoints`, { pageSize: String(opts.pageSize ?? 50), filter, pageToken })) as { dataPoints?: unknown[]; nextPageToken?: string } | null;
      out.push(...(r?.dataPoints ?? []));
      pageToken = r?.nextPageToken || undefined;
      if (!pageToken) break;
    }
    return out;
  }

  return { get, list };
}
export type GoogleClient = ReturnType<typeof createClient>;
