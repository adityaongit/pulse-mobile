# Google Health API: ECG and irregular rhythm

Health Connect carries neither ECG readings nor irregular rhythm notifications (IRN), so the Health Monitor's heart-rhythm
card had no source after the move to Health Connect (`docs/rewrite-plan.md`). Pulse now reads those two data types, and
only those, from the Google Health API (v4) on the phone. Everything else still comes from Health Connect.

- No server and no client secret: the token comes from Google Play services' Authorization API
  (`modules/pulse-google`), for the Android OAuth client registered in the owner's own Google Cloud project.
- No refresh token exists on the phone, and the access token (one hour) is held in memory only
  (`src/google/auth.ts`). Once the owner has consented, Play services hands out a fresh token without a screen.
- Read-only scopes: `googlehealth.ecg.readonly` and `googlehealth.irn.readonly`.
- The records go to the Store's `health_records` (kinds `ecg` and `irn`), which a Health Connect re-import leaves alone.

```mermaid
flowchart LR
  S[Settings › Google Health › Connect] --> A[Play services consent screen]
  A --> T[Access token, memory only]
  T --> I[GET users/me/identity]
  I -->|linked| E[List electrocardiogram data points]
  I -->|400 ACCOUNT_NOT_LINKED| L[Link a Google Health profile]
  E --> N[List irregular-rhythm-notification data points]
  N --> R[health_records upsert]
  F[Each foreground sync, while connected] -->|silent token| E
  R --> M[Health Monitor heart rhythm, ECG page with trace, /irn]
```

## One-time setup by the owner

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project and enable the **Google Health API**.
2. Configure the OAuth consent screen: user type **External**, publishing status **Testing**, your own Google account as a
   test user. Add the scopes `https://www.googleapis.com/auth/googlehealth.ecg.readonly` and
   `https://www.googleapis.com/auth/googlehealth.irn.readonly`.
3. Create an OAuth client of type **Android** with the package name `in.portlabs.pulse` and the SHA-1 of the key that
   signs the build you run: the debug keystore for a development build, the release (or Play App Signing) key for a
   release. Each key needs its own Android client. No client id goes into the code: Play services matches the app by
   package and signature.
4. Sign in to the Google Health app with the same Google account and create a Google Health profile, or migrate the
   legacy Fitbit account. Without a profile the API answers `400 FAILED_PRECONDITION` / `ACCOUNT_NOT_LINKED`, and
   Settings links to `https://fitbit.google.com/auth/signup`.
5. In Pulse: Settings › Data source › Google Health › **Connect**.

Limits of this setup: the scopes are Restricted, so an app in Testing serves at most 100 test users, and Google may ask
for consent again after a few days; Pulse then shows "Google needs your consent again" and **Fetch now** opens the
consent screen. A watch without ECG (such as the Fitbit Air) sends notifications only, and both features are available
in some countries only.

## What is fetched

| | Request | Filter on later runs | Record `data` |
|---|---|---|---|
| ECG | `GET /v4/users/me/dataTypes/electrocardiogram/dataPoints` | `electrocardiogram.interval.start_time >= "<RFC 3339>"` | `{ result, avgBpm, endTs?, hz?, scale?, lead?, waveform? }` |
| IRN | `GET /v4/users/me/dataTypes/irregular-rhythm-notification/dataPoints` | `irregular_rhythm_notification.interval.civil_start_time >= "<YYYY-MM-DD>"` | `{ alertWindows: [{ start, end, beats: [{ t, bpm }] }], endTs }` |

- The first run reads the whole history. Later runs start 30 days before the last fetch, since the API has no change
  feed and a reading can reach Google late. Pages follow `nextPageToken` (50 points a page, at most 40 pages). Records
  are upserted by the data point's id, so a repeat changes nothing.
- If the API refuses a filter as invalid (400), the list is read once more without it. The IRN filter follows the
  documented civil-start pattern for session types; the reference doesn't name IRN in it.
- `resultClassification` keeps Google's enum (`NORMAL_SINUS_RHYTHM`, `ATRIAL_FIBRILLATION`, `INCONCLUSIVE`,
  `INCONCLUSIVE_HIGH_HEART_RATE`, `INCONCLUSIVE_LOW_HEART_RATE`, `UNREADABLE`, `NOT_ANALYZED`, unspecified). The data
  type guide's example says `SINUS_RHYTHM`, which Pulse reads as `NORMAL_SINUS_RHYTHM`.
- `beatsPerMinuteAvg` is an int64 sent as a string. The trace (`waveformSamples`, integers; a sample /
  `millivoltsScalingFactor` is mV; lead I) is kept as little-endian Int16 in base64 (`src/google/waveform.ts`), about
  20 KB for 30 seconds at 250 Hz. A trace with a sample outside Int16 is dropped and the reading kept.
- A data point without a usable start time is dropped and counted (`google.ecg.rejected`).
- Records Google deletes stay in Pulse: the API has no deletion feed. Settings can remove all of them.

## Errors

| Answer | Pulse |
|---|---|
| 401 | Drops the token (`clearToken`), asks Play services for another without a screen, retries once; then "consent again" |
| 403 `MISSING_OAUTH_SCOPE` and other 403 | "Allow both ECG and irregular rhythm on the consent screen" |
| 403 "Could not mint UberMint from GaiaMint" | A legacy Fitbit account: treated as not linked |
| 400 `FAILED_PRECONDITION` / `ACCOUNT_NOT_LINKED` | Not connected; Settings links to the Google Health sign-up |
| 429 | Waits with full jitter (up to 1, 2 and 4 seconds) and retries three times |
| 5xx, no network | "Try again later" |

Failures are reported with codes only (`docs/telemetry.md`): `google.auth.failed` (`reason`: the native code),
`google.fetch.failed` (`status`, `dataType`), `google.ecg.rejected` (`count`). Never a token, a URL or a value.

## Disconnect

Disconnect posts the current token to Google's revocation endpoint (`https://oauth2.googleapis.com/revoke`), which ends
the whole grant, then drops it from Play services' cache. When no token can be had without a screen, Pulse says so and
the owner removes its access in their Google Account (Security › Third-party connections). The fetched records stay
until the owner removes them.

## On the screens

- Health Monitor's heart-rhythm card lists the readings (`src/queries/health.ts` heartRhythm) and opens `/irn` for the
  notifications.
- The ECG page draws the trace (`EcgStrip`: 5-second rows on a 0.2 s × 0.5 mV grid, ECG paper's proportions) and the
  day's numbers: the reading's average beside that day's resting HR, Recovery, HRV against baseline, Stress, the night's
  sleep and the day before's journal (`src/queries/heartRhythmExtras.ts`).
- `/irn` lists each notification's alert windows with the beat-by-beat rate and the same day context.
- The coach reads both through `get_heart_rhythm`, never the trace.

Not built yet: drawing the alert windows over the day's heart-rate chart, monthly notification counts in Reports, and a
fetch from the background task (the Authorization API needs an activity).

## Sources

- Google Health API: [dataPoints.list](https://developers.google.com/health/reference/rest/v4/users.dataTypes.dataPoints/list),
  [data points](https://developers.google.com/health/reference/rest/v4/users.dataTypes.dataPoints),
  [vitals](https://developers.google.com/health/data-types/vitals), [getIdentity](https://developers.google.com/health/reference/rest/v4/users/getIdentity),
  [errors](https://developers.google.com/health/reference/rest/v4/errors), [troubleshooting](https://developers.google.com/health/troubleshooting),
  [setup](https://developers.google.com/health/setup).
- Android: [Authorize access to Google user data](https://developer.android.com/identity/authorization),
  [AuthorizationRequest.Builder](https://developers.google.com/android/reference/com/google/android/gms/auth/api/identity/AuthorizationRequest.Builder),
  [AuthorizationResult](https://developers.google.com/android/reference/com/google/android/gms/auth/api/identity/AuthorizationResult),
  [ClearTokenRequest.Builder](https://developers.google.com/android/reference/com/google/android/gms/auth/api/identity/ClearTokenRequest.Builder).
- OAuth: [revoking a token](https://developers.google.com/identity/protocols/oauth2/native-app#tokenrevoke).
