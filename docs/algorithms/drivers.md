# What moves it

`src/core/algorithms/drivers.ts` and `src/queries/drivers.ts`. Home blood pressure and glucose each set a daily
outcome (the morning's mean systolic; a sensor day's mean glucose) against yes/no factors of the day before, the way
journal impact (`src/core/algorithms/journalImpact.ts`) sets next-day Recovery against journal answers.

## Factors

For an outcome on day *d*:

| Factor | Yes when | No when |
|---|---|---|
| A journal behaviour | answered yes for *d* − 1 | answered no for *d* − 1 |
| Short night | the main sleep ending on *d* had under 7 hours asleep | 7 hours or more |
| Harder day | *d* − 1's day strain is above the median over the window | at or below |
| More stressful day | *d* − 1's average stress is above the median over the window | at or below |

A day without the data (no answer, no sleep, no score) is neither. Seven hours is the adult minimum of the AASM and
Sleep Research Society consensus (Watson et al. 2015). The medians are the person's own over the 90 days, so "harder"
means harder than usual for them.

## Effect

Over the 90 days ending on the latest day (`driversConfig`):

- Δ = mean(yes) − mean(no), with at least 5 days of each; fewer is "not enough days".
- A 90 % percentile bootstrap interval of Δ from 1000 resamples, seeded by the outcome and the factor (`mulberry32`,
  `hash` from `journalImpact.ts`), so the same data always gives the same answer.
- The interval entirely above zero is **higher**, entirely below **lower**, otherwise **no clear difference**.

The list shows clear differences first (largest first), then up to five without a clear difference; factors short of
days are counted in one line. The page says it is the person's own days side by side, not a cause.

## Tests

`src/core/algorithms/drivers.test.ts` (a clear difference, no clear difference, not enough days, window and order
independence) and the blood pressure query test (a journal behaviour the day before).
