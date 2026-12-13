# Glucose

Health › Glucose (`/health/glucose`, `src/queries/glucose.ts`) reads every blood glucose reading Health Connect holds:
a continuous monitor (CGM) writing every 5 to 15 minutes, or a meter's spot readings. Everything is computed when the
screen opens; nothing goes through the pipeline, so `SCORING_VERSION` is unchanged.

## Import

`mapGlucose` (`src/health/import.ts`) keeps each `BloodGlucoseRecord` as its own row (`glucose_readings`, through
`upsertGlucose`): time, local day, mg/dL (one decimal), and Health Connect's specimen source, meal type and relation to
a meal as their constant names (`INTERSTITIAL_FLUID`, `FASTING` …; unknown is null). A reading at or below zero, above
1000 mg/dL or without a time is skipped. The day mean the charts use is still written beside it. `IMPORT_VERSION` 13
re-reads the history window so readings from before the change are stored too; a re-import replaces the window's rows.

## Sensor days and meter readings

A reading is a sensor's when Health Connect marks it interstitial fluid, or when its app has a sensor day: 48 or more of
its readings in one day (`glucoseConfig.cgmDayReadings`, one every 30 minutes) within the readings read (90 days on the
Glucose screen and the Health tile, the 14 days to the day in the timeline). Every other reading is a meter reading
(`sensorOf`, `src/queries/glucose.ts`). So a sensor's partial days (today until it reaches 48, the day it starts and the
day it ends) stay the sensor's, and a meter reading on a sensor day stays the meter's. A person can have both: a meter
reading is never mixed into the sensor summary.

## The 14-day summary

`cgmSummary(points, 14)` over the sensor's readings in the last 14 days:

| Value | How | Source |
|---|---|---|
| Mean | all readings | |
| SD, %CV | sample SD; CV = SD / mean × 100 | target ≤ 36 % (Battelino 2019) |
| GMI | 3.31 + 0.02392 × mean mg/dL, shown from 10 days | Bergenstal 2018, PMID 30224348 |
| Ranges | < 54, 54–69, 70–140, 70–180, 181–250, > 250 | Battelino 2019, PMID 31177185 |
| Overnight mean | readings 00:00–05:59 | |
| Coverage | readings × the sensor's interval / 14 days | consensus asks 70 % over 14 days |

- **GMI.** Bergenstal et al. 2018 (Diabetes Care 41(11):2275-80, PMC6196826) derived it from people wearing a CGM
  with a lab HbA1c, and asked for "at least 10 and preferably 14 or more days" of data. Pulse shows none under 10 days of
  sensor data. The page says a lab HbA1c can differ.
- **Ranges and targets.** The international consensus (Battelino et al. 2019, Diabetes Care 42(8):1593-1603,
  PMC6973648) sets the ranges and, for diabetes, the targets shown: over 70 % in 70–180, under 4 % below 70, under 1 %
  below 54, under 25 % above 180, under 5 % above 250, CV 36 % or less, from 14 days with 70 % of readings. The page
  says the targets are for diabetes care.
- **Without diabetes.** Shah et al. 2019 (J Clin Endocrinol Metab 104(10):4356-64, PMID 31127824): healthy children and
  adults without diabetes spent a median 96 % of the day between 70 and 140 mg/dL, mean about 99 mg/dL, CV about 17 %. The page
  quotes the 96 %; it draws no threshold of its own.
- **The day's shape.** `hourlyProfile`: each hour's 25th, 50th and 75th percentile over the window; the screen draws
  the median with 70–140 shaded.

## Meal responses

`mealResponse(points, mealTs, nextMealTs)`, for each meal logged in Pulse or read from Fitbit in the last 14 days
(`nutrition-log` entries; entries within 30 minutes of a meal's first entry are one meal, `mergeMeals`):

```mermaid
flowchart LR
  B[Baseline: median of readings 30 min before, ≥ 2] --> P[Peak: highest reading 0–180 min]
  B --> I[iAUC 0–120 min above baseline]
  P --> R[Rise = peak − baseline, minutes to peak]
```

- **Baseline.** The median of readings in the 30 minutes up to the meal, at least 2.
- **Area.** The incremental area under the curve over 2 hours, "ignoring the area beneath the fasting concentration",
  by the trapezoid rule, with a segment that crosses the baseline cut where it crosses (FAO/WHO 1998, *Carbohydrates in
  human nutrition*, ch. 4). Units are mg/dL·min.
- **Gaps.** No response is read when readings miss the 2 hours' end or leave a gap over 30 minutes.
- **Overlap.** A meal followed by another within 2 hours is marked: its response mixes both.
- The food log shows a meal's response under each of its foods and links to the page. No food is called good or bad:
  the numbers are the person's own.

## Meter readings

Averages over 90 days for readings marked fasting, before a meal and after a meal, and the latest 20. The page quotes
the ADA's usual fasting reference (under 100 mg/dL), as Blood work does for a lab fasting glucose.

## What moves the daily mean

Sensor days with at least 70 % of the fullest day's readings; each day's mean against the factors of
[drivers.md](drivers.md).

## Tests

`src/core/algorithms/glucose.test.ts` (GMI, ranges, summary and sufficiency, hourly profile, iAUC with crossings, meal
responses and their gaps, meal merging), `src/health/glucose.test.ts` (mapping), `src/health/sync.test.ts` (rows and
the day mean), `src/queries/glucose.test.ts` (sensor summary, meals with merged foods, meter readings).
