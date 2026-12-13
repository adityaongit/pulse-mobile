// Google Health API access tokens on the phone (android/…/PulseGoogleModule.kt, Google Play services' Authorization
// API). Without the native module (tests, web, Expo Go) every call fails with UNAVAILABLE. Tokens are never stored or
// logged: src/google/auth.ts keeps the current one in memory.
import { requireOptionalNativeModule } from "expo";

export type GoogleToken = { accessToken: string; scopes: string[] };
type Native = { authorize(scopes: string[], interactive: boolean): Promise<GoogleToken | null>; clearToken(token: string): Promise<void> };
const native = requireOptionalNativeModule<Native>("PulseGoogle");

const unavailable = () => Promise.reject(Object.assign(new Error("No native module."), { code: "UNAVAILABLE" }));

/** Whether this build has the module (a development or release build; not tests or Expo Go). */
export const googleAuthAvailable = () => native != null;

/** A token for `scopes`; null when consent is needed and `interactive` is false. Rejects with an error whose `code` is stable. */
export function authorize(scopes: string[], interactive: boolean): Promise<GoogleToken | null> {
  return native ? native.authorize(scopes, interactive) : unavailable();
}

/** Drops a refused token from Google Play services' cache. */
export function clearToken(token: string): Promise<void> {
  return native ? native.clearToken(token) : unavailable();
}
