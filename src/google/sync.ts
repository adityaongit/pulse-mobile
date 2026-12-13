// Fetches ECG readings and irregular-rhythm notifications from the Google Health API into the Store's health records.
// The first run reads the whole history; later runs from 30 days before the last fetch (the API has no change feed, and
// a reading can arrive late from the watch). Upserts by id, so a repeat changes nothing. docs/google-health-api.md.
import type { Store } from "@/data/store";
import { localDay } from "@/lib/time";
import { authProblem, createClient, GoogleAuthError, GoogleError, type GoogleClient, type GoogleDeps, type GoogleProblem } from "./client";
import { mapEcg, mapIrn } from "./records";

export const OVERLAP_S = 30 * 86_400;
export type GoogleStage = "identity" | "electrocardiogram" | "irregular-rhythm-notification";
export type GoogleSyncResult =
  | { ok: true; ecg: number; irn: number; rejected: number }
  | { ok: false; problem: GoogleProblem; status: number | null; stage: GoogleStage; authCode: string | null };

/** RFC 3339 in UTC, whole seconds. */
const iso = (s: number) => new Date(s * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");

/** A list that drops its filter once if the API refuses it as invalid (400 other than an unlinked account). */
async function listOf(client: GoogleClient, dataType: string, filter: string | undefined) {
  try {
    return await client.list(dataType, filter);
  } catch (e) {
    if (filter && e instanceof GoogleError && e.status === 400 && e.problem === "failed") return client.list(dataType, undefined);
    throw e;
  }
}

export async function syncGoogleHealth(store: Store, deps: GoogleDeps, o: { interactive: boolean; timeZone: string; lastFetchedAt: number | null; checkIdentity: boolean }): Promise<GoogleSyncResult> {
  const client = createClient(deps, o.interactive);
  const since = o.lastFetchedAt === null ? null : o.lastFetchedAt - OVERLAP_S;
  let stage: GoogleStage = "identity";
  try {
    // Before calling an account connected: an unlinked account answers 400 ACCOUNT_NOT_LINKED here.
    if (o.checkIdentity) await client.get("users/me/identity");
    stage = "electrocardiogram";
    const ecg = mapEcg(await listOf(client, stage, since === null ? undefined : `electrocardiogram.interval.start_time >= "${iso(since)}"`), o.timeZone);
    stage = "irregular-rhythm-notification";
    const irn = mapIrn(await listOf(client, stage, since === null ? undefined : `irregular_rhythm_notification.interval.civil_start_time >= "${localDay(since, o.timeZone)}"`), o.timeZone);
    const rows = [...ecg.rows, ...irn.rows];
    if (rows.length) await store.upsertHealthRecords(rows);
    return { ok: true, ecg: ecg.rows.length, irn: irn.rows.length, rejected: ecg.rejected + irn.rejected };
  } catch (e) {
    if (e instanceof GoogleError) return { ok: false, problem: e.problem, status: e.status, stage, authCode: null };
    if (e instanceof GoogleAuthError) return { ok: false, problem: authProblem(e.code), status: null, stage, authCode: e.code };
    throw e;
  }
}
