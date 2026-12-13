// The phone's side of Google sign-in for the Google Health API: the current access token in memory only (never stored,
// never logged), minted by Google Play services (modules/pulse-google). Scopes: ECG and irregular rhythm, read-only.
import { authorize, clearToken } from "../../modules/pulse-google";
import { GoogleAuthError, type GoogleDeps } from "./client";

export const GOOGLE_SCOPES = ["https://www.googleapis.com/auth/googlehealth.ecg.readonly", "https://www.googleapis.com/auth/googlehealth.irn.readonly"];
/** Tokens last an hour; a cached one is used for 50 minutes. */
const TTL_MS = 50 * 60_000;
let cached: { token: string; at: number } | null = null;

/** A token, cached or minted; null when consent is needed and `interactive` is false. Throws GoogleAuthError. */
export async function googleToken(interactive: boolean): Promise<string | null> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.token;
  cached = null;
  let r: Awaited<ReturnType<typeof authorize>>;
  try {
    r = await authorize(GOOGLE_SCOPES, interactive);
  } catch (e) {
    throw new GoogleAuthError((e as { code?: string } | null)?.code ?? "FAILED");
  }
  if (!r?.accessToken) return null;
  cached = { token: r.accessToken, at: Date.now() };
  return r.accessToken;
}

/** Drops a token the API refused, here and in Play services' cache. */
export async function dropGoogleToken(token: string): Promise<void> {
  if (cached?.token === token) cached = null;
  await clearToken(token).catch(() => {});
}

export const googleDeps = (): GoogleDeps => ({ fetch: (...a) => fetch(...a), token: googleToken, drop: dropGoogleToken });

/**
 * Revokes Pulse's access at Google (the OAuth revocation endpoint, which ends the whole grant) and drops the token.
 * False when no token could be had without a screen, or Google didn't confirm: the owner can remove access in their
 * Google Account.
 */
export async function revokeGoogle(fetcher: typeof fetch = fetch): Promise<boolean> {
  const token = await googleToken(false).catch(() => null);
  if (!token) return false;
  const res = await fetcher("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `token=${encodeURIComponent(token)}` }).catch(() => null);
  await dropGoogleToken(token);
  cached = null;
  return !!res?.ok;
}
