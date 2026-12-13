// The Google Health connection (Settings › Data source): whether the owner connected it, when Pulse last fetched, the
// last problem, kept in AsyncStorage "pulse.google". No token is stored (src/google/auth.ts holds the current one in
// memory). A silent fetch follows each foreground sync while connected; it never opens a screen.
import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Store } from "@/data/store";
import type { GoogleProblem } from "@/google/client";
import { googleDeps, revokeGoogle } from "@/google/auth";
import { syncGoogleHealth, type GoogleSyncResult } from "@/google/sync";
import { report } from "@/lib/telemetry";
import { googleAuthAvailable } from "../../modules/pulse-google";

export const GOOGLE_KEY = "pulse.google";
export type GoogleStatus = { connected: boolean; lastFetchedAt: number | null; problem: GoogleProblem | null; counts: { ecg: number; irn: number } | null };
const EMPTY: GoogleStatus = { connected: false, lastFetchedAt: null, problem: null, counts: null };

let status: GoogleStatus = EMPTY;
let busy = false;
let snapshot = { ...status, busy };
const listeners = new Set<() => void>();
const emit = () => {
  snapshot = { ...status, busy };
  listeners.forEach((l) => l());
};
const set = async (next: Partial<GoogleStatus>) => {
  status = { ...status, ...next };
  emit();
  await AsyncStorage.setItem(GOOGLE_KEY, JSON.stringify(status)).catch(() => {});
};
const loaded: Promise<void> = AsyncStorage.getItem(GOOGLE_KEY)
  .then((raw) => {
    const s = raw ? (JSON.parse(raw) as Partial<GoogleStatus>) : null;
    if (s && typeof s.connected === "boolean") {
      status = { ...EMPTY, ...s };
      emit();
    }
  })
  .catch(() => {});

export const googleSupported = () => googleAuthAvailable();
export function useGoogleStatus() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => snapshot,
    () => snapshot,
  );
}

/** Problems worth a coded report: not the owner's choices or a missing build. */
function reportProblem(r: Extract<GoogleSyncResult, { ok: false }>) {
  if (r.authCode) {
    if (r.problem !== "cancelled" && r.problem !== "unavailable") void report("google.auth.failed", { reason: r.authCode });
  } else if (r.status !== null) void report("google.fetch.failed", { status: r.status, dataType: r.stage });
}

async function fetchNow(store: Store, timeZone: string, interactive: boolean, first: boolean): Promise<GoogleSyncResult | null> {
  if (busy) return null;
  busy = true;
  emit();
  try {
    const r = await syncGoogleHealth(store, googleDeps(), { interactive, timeZone, lastFetchedAt: first ? null : status.lastFetchedAt, checkIdentity: first });
    if (r.ok) {
      if (r.rejected) void report("google.ecg.rejected", { count: r.rejected });
      await set({ connected: true, lastFetchedAt: Math.floor(Date.now() / 1000), problem: null, counts: { ecg: r.ecg, irn: r.irn } });
    } else {
      reportProblem(r);
      // A first connection that failed stays disconnected; a connected one keeps its records and shows the problem.
      if (!first || status.connected) await set({ problem: r.problem });
    }
    return r;
  } finally {
    busy = false;
    emit();
  }
}

/** Connect: Google's consent screen, the identity check, then the whole history. */
export async function connectGoogle(store: Store, timeZone: string): Promise<GoogleSyncResult | null> {
  await loaded;
  return fetchNow(store, timeZone, true, true);
}

/** Sync now: may show the consent screen again when the grant lapsed. */
export async function syncGoogleNow(store: Store, timeZone: string): Promise<GoogleSyncResult | null> {
  await loaded;
  if (!status.connected) return null;
  return fetchNow(store, timeZone, true, false);
}

/** After a foreground sync: quietly, only while connected; true when records came in. */
export async function refreshGoogle(store: Store, timeZone: string): Promise<boolean> {
  await loaded;
  if (!status.connected || !googleAuthAvailable()) return false;
  const r = await fetchNow(store, timeZone, false, false);
  return !!r?.ok && r.ecg + r.irn > 0;
}

/** Disconnect: revoke the grant at Google when a token can be had, forget the connection, and drop the records if asked. */
export async function disconnectGoogle(store: Store, deleteRecords: boolean): Promise<{ revoked: boolean }> {
  await loaded;
  const revoked = await revokeGoogle().catch(() => false);
  if (deleteRecords) await store.deleteHealthRecords();
  await set(EMPTY);
  return { revoked };
}
