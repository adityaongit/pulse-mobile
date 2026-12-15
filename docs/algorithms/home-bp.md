# Home blood pressure

Health › Blood pressure (`/health/blood-pressure`, `src/queries/homeBp.ts`) starts with the watch's signal, which needs no
cuff ([watch-signals.md](watch-signals.md)). Below it, this page's subject: the cuff readings Health Connect already gives
the Monitor (`allBloodPressure`), summarised the way home monitoring guidelines ask, instead of reading one value against
the clinic thresholds (`classifyBloodPressure`). Without a single cuff reading these parts fold into one line. Everything
is computed when the screen opens; nothing goes through the pipeline, so `SCORING_VERSION` is unchanged. A wearable's
estimate (`quality: "derived"`) is never a home measurement: it is counted on the page and left out of every average.

> **Sources not re-read.** The guideline texts (ESH 2021 practice guidelines PMID 33710173, ESH 2023 PMID 37345492,
> ACC/AHA 2017 Table 11 PMID 29133356, AHA/AMA SMBP 2020 PMID 32567342, ISH 2020 PMID 32370572, NICE NG136) were behind
> paywalls or refused automated reads when this was written (December 2026). The protocol and thresholds below are the
> widely published values of those documents, not re-checked against their full text. Check them before changing a
> number here.

## The home week

`src/core/algorithms/homeBp.ts`, `homeWeek(readings, asOf)`.

```mermaid
flowchart LR
  R[Cuff readings] --> S{Time of day}
  S -->|04:00–11:59| M[Morning]
  S -->|16:00–23:59| E[Evening]
  S -->|other| X[Left out]
  M --> W[Latest 7 days with a reading]
  E --> W
  W --> D{Measured days − first ≥ 3?}
  D -->|no| N[Not enough: how many days so far]
  D -->|yes| A[First day left out, the rest averaged]
```

- **Window.** The 7 days ending on the latest day with a morning or evening reading on or before today.
- **Sessions.** Morning is 04:00 to 11:59 local time, evening 16:00 to 23:59. Guidelines ask for readings on waking
  (before medicines and breakfast) and in the evening; a midday reading is a spot check and shows only on the Monitor.
- **First day out.** The first measured day of the window is dropped: readings run high while the routine is new (ESH).
- **Minimum.** 3 measured days after the first (`homeBpConfig.minDays`), so 4 in the window. ESH asks for at least 3
  days and prefers 7.
- **Average.** Every kept morning and evening reading, each counted once; morning and evening are also averaged apart.

## Thresholds

| Guideline | Home average | Label | Office equivalent |
|---|---|---|---|
| ESH | ≥ 135 or ≥ 85 | 135/85 or above | 140/90 |
| ESH | below | Below 135/85 | |
| ACC/AHA (Table 11, corresponding values) | < 120 and < 80 | Normal | 120/80 |
| ACC/AHA | 120–129 and < 80 | Elevated | 120–129/<80 |
| ACC/AHA | 130–134 or 80–84 | Stage 1 range | 130/80 |
| ACC/AHA | ≥ 135 or ≥ 85 | Stage 2 range | 140/90 |

The guideline is the one the person picked for the Monitor (`profile.display.bp`, default ACC/AHA). The home average is
rounded before it is judged, as the screen shows it. The labels say "range": an average of home readings is a signal to
take to a clinician, not a diagnosis.

## The rest of the page

- **Morning and evening, 30 days.** The two sessions' averages over the last 30 days (`meanOf`).
- **Weekly averages.** 13 blocks of 7 days ending today (`weeklyMeans`), every morning and evening reading; an empty
  week is a gap. The sparkline shades 90 to 135 systolic.
- **What moves your morning reading.** Each day's mean morning systolic against the factors of
  [drivers.md](drivers.md).
- **Google Health monthly trend.** The latest `bp-trend` entry the person typed (`/trend-log?kind=bp`, see
  [metabolic.md](metabolic.md)).

## Tests

`src/core/algorithms/homeBp.test.ts` (sessions, first day out, minimum days, thresholds, weekly means) and
`src/queries/homeBp.test.ts` (derived readings left out, guideline switch, short week, monthly trend, drivers, the watch's
signal with and without a cuff).
