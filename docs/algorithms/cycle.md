# Cycle

Health › Cycle (`/health/cycle`, `src/queries/cycle.ts`) turns the periods and ovulation tests a female profile logs in
Pulse or reads from Health Connect (`menstrual-period`, `ovulation-test` entries) into cycles, and sets the wearable's
nightly values against the cycle's phases. Everything is computed when a screen opens; nothing goes through the
pipeline, so `SCORING_VERSION` is unchanged and Recovery is scored as before. A male profile sees none of it, as the log
shows no cycle entries for one.

`src/core/algorithms/cycle.ts`, settings in `cycleConfig`.

```mermaid
flowchart LR
  B[Bleeding entries, spotting aside] --> P[Periods: at most one day apart merge]
  P --> C[Cycles: start to next start]
  C --> S[Statistics: 15–60-day cycles, newest 12]
  S --> N[Next period: latest start + median, quartile window]
  C --> O{Ovulation}
  O -->|positive LH test| L[Day after the test]
  O -->|temperature shift| T[Day before the shift]
  O -->|neither| K[Counted back from the next start]
  O --> F[Phases]
```

## Periods and cycles

- **Periods.** Bleeding entries overlapping or at most one day apart are one period. Spotting entries are left out.
- **Cycles.** From one period's start to the next's. A cycle under 15 or over 60 days stays in the list but out of the
  statistics: it is usually a missed or an extra log, not a cycle.
- **Statistics.** The newest 12 counted cycles: median length, the quartiles (shown as "usually 26 to 30 days") and the
  median period length.
- **Prediction.** With 3 counted cycles: the latest start plus the median, the window from the lower to the upper
  quartile. Past the window with no new period, the page says how many days.
- **Reference.** The page quotes FIGO's normal adult cycle (24 to 38 days, varying by up to 7 to 9 days between cycles),
  as stated in Jain, Munro and Critchley 2023 (Int J Gynaecol Obstet 162 Suppl 2:29-42, PMC10952771), which attributes it
  to FIGO's 2011 system. Pulse draws no threshold from it.

## Ovulation

In order, the first a cycle has:

1. **A positive LH test** (`POSITIVE` or `LUTEINIZING_HORMONE_SURGE`) after the period: ovulation the next day, a
   window of ±1 day. The WHO Task Force (1980, Am J Obstet Gynecol 138(4):383-90, PMID 6775535) found ovulation a median
   32 hours after the LH rise (24 to 56 hours) and 16.5 hours after its peak.
2. **A temperature shift** in the nightly skin temperature: three readings in a row higher than each of the six before
   them, the third at least 0.2 °C over the highest of the six, with no night missing. Ovulation the day before the
   first high reading, ±1 day. This is the symptothermal "three over six" rule as usually described; its primary text
   (the Sensiplan rules behind Frank-Herrmann et al. 2007, Hum Reprod 22(5):1310-19, PMID 17314078) could not be read,
   and it was written for waking temperature, not a wearable's skin temperature. It confirms ovulation after the fact.
3. **Counted back** from the next start (for the running cycle, the predicted one): 13 days, ±2. Bull et al. 2019
   (npj Digit Med 2:83, PMC6710244) found a mean luteal phase of 12.4 days (spread 7 to 17) in 612,613 real-world
   cycles, shorter than the textbook 14. With 3 completed cycles placed by a test or a shift, the person's own median
   (days from ovulation to the next start, 7 to 17) replaces the 13.

Without any of these (fewer than 3 cycles and no test), the days after the period have no phase and the page says what
it needs.

## Phases

| Phase | Days |
|---|---|
| Period | the period's days |
| Follicular | after the period, before the ovulation window |
| Ovulation window | the estimate's window |
| Luteal | after the window, before the next start |

## Phase averages

For each of resting HR, HRV, skin temperature against its baseline (`nightlyTempC − tempBaselineC`), breathing rate,
Recovery and Sleep Performance: the mean over every day of each phase in the newest 12 completed, counted cycles, shown
once a phase has 5 readings from 2 cycles. Last night's value sits beside them. Recovery and the Monitor show today's
cycle day and phase, and, outside the follicular phase, how much the person's resting HR usually differs from their
follicular average. No population claim is made about how phases move these numbers: the averages are the person's own.

## Not built

A notification when a period is due (planned as off by default) is not built yet.

## Tests

`src/core/algorithms/cycle.test.ts` (merging, the shift rule and its gaps, statistics, prediction, LH and temperature
placement, the own luteal length, left-out cycles, phases) and `src/queries/cycle.test.ts` (male profile, spotting,
prediction, phase averages, late cycles).
