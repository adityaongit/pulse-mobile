# Watch signals: blood pressure and insulin resistance

Two cards, **Blood pressure signals** (Health › Blood pressure) and **Insulin resistance signals** (Health › Metabolic
health), say whether a month of the watch's own values moved towards what people with high blood pressure, or with
insulin resistance, showed in Google's open WEAR-ME data, set against the person's own three months before. Nothing has
to be measured or typed. Neither card is a reading: no mmHg and no HOMA-IR is ever shown, and both say so.

`src/core/algorithms/watchSignals.ts` (the formulas, the change), `src/queries/watchSignals.ts` (days and months),
`src/screens/health/WatchSignal.tsx` (the card), `scripts/fitWatchSignals.ts` (the fit). Everything is worked out when a
page opens; nothing is stored, so `SCORING_VERSION` is unchanged.

## Where the others get theirs

| | Blood pressure | Insulin resistance |
|---|---|---|
| **Google** | The raw pulse wave (PPG) and movement, no cuff [1][2] | Heart rhythm, sleep and movement, checked against fasting blood tests [3][4][5] |
| **Samsung** | The pulse wave, set to an upper-arm cuff every 28 days [6] | No such feature found |
| **Apple** | 30 days of the pulse wave; a notification, not a trend [7] | No such feature found |

A blood pressure estimate needs the pulse wave, and Health Connect has no record for it. In Google's own work, heart
rate, HRV and movement without the wave add little to age, sex and BMI: AUROC 0.689 to 0.694, against 0.739 with the
wave [2], and 0.762 to 0.780 in another cohort [4]. (AUROC is how often a person with the condition scores above one
without it: 0.5 is a coin, 1 is always.) Insulin resistance is different: Google reads it from heart rate, sleep and
movement, which Health Connect has as daily values. Its own model reads them minute by minute and isn't published.
Google's monthly levels are in neither Health Connect nor the Google Health API, so `/trend-log` still takes them by
hand.

So Pulse can show a direction for both, weak for blood pressure, and a blood pressure for neither.

## How it works

```mermaid
flowchart TD
  H[(Health Connect days)] --> F{Full day?<br/>12 h worn, 100 steps, the watch's<br/>resting HR, HRV, a night}
  F -->|no| X[Left out]
  F -->|yes| M{Month: 15 full days?}
  F -->|yes| B{3 months before:<br/>30 full days?}
  M -->|no| N[Days so far and days to go]
  B -->|no| N
  M -->|yes| S[Score of the month]
  B -->|yes| U[Score of the months before]
  S --> D[Difference]
  U --> D
  D --> L{Big enough, and<br/>3 standard errors from none?}
  L -->|yes| C[Higher or Lower, and what moved it]
  L -->|no| E[About the same]
  S --> T[+ age, sex, weight, blood panel]
  T --> P[Third of the study's people]
```

### Days and months

- **Full day.** Worn at least 720 minutes (Pulse Age's rule, `HEALTHSPAN_MIN_HR_MINUTES`), at least 100 steps, the
  watch's resting heart rate, an HRV and the main sleep's time in bed. Today never counts: it isn't over.
- **The watch's resting heart rate** is the daily value in Health Connect (`metrics.rhrBpm`), which the formulas were
  fitted on. Where a day has none, other screens fall back to Pulse's estimate from the night; here the day is left out.
  The estimate reads lower (one wearer saw 52 against 57, `docs/reddit-feedback-2026-10-16.md` B17), so months that
  pass from one to the other would say "Higher" of someone who hasn't changed.
- **Month.** The calendar month, from 15 full days, the fewest the All of Us step study kept [8]. This month is shown as
  "so far" once it has them; until then the last month is, if it has them.
- **The months before.** The three calendar months before it, together at least 30 full days.
- **The next level.** `next` says what it waits for. Taking every day from today on as a full one, it finds the first
  month that gets its 15 with 30 before it, and the days until then: the fewest it can take, 45 to 75 for someone
  starting from nothing, by where in the month they start. The full days so far are that month's own and, with no level
  yet, those of the three months before it too. Someone who starts on 1 December has 9 days on the 10th and 37 to go, as
  January is the first month with enough to be set against.
- **Never rewritten.** A month reads its own days and earlier ones only, so later data never changes it. Its weight is
  the month's own, else the latest of the three months before; its blood panel was drawn in the 12 months up to its end.
- **Study ages.** Outside 21 to 80 the third is hidden; the direction stays.

### The formulas

Ridge regressions on `ir_prediction_data.pq` [5], one row per person with the averages of their Fitbit or Pixel Watch:
1,165 people in the US aged 21 to 80. Google published no coefficients, so `scripts/fitWatchSignals.ts` works them out.
Left out: 54 people on beta blockers, which slow the heart, and for insulin resistance 12 more on insulin, which the
blood test would count. Blood pressure's formula is logistic, on high blood pressure as the person reported it; the
others are linear, on ln(HOMA-IR).

| Input | Blood pressure | IR: watch | IR: + weight | IR: + fasting panel |
|---|---|---|---|---|
| Intercept | −5.5834 | −0.6437 | −1.9013 | −12.3505 |
| Age, years | 0.06661 | 0.00539 | 0.00616 | −0.00201 |
| Female | −0.24415 | −0.16372 | −0.20905 | 0.01497 |
| Resting HR, bpm | 0.02952 | 0.02776 | 0.02087 | 0.01177 |
| ln HRV, ms | −0.32636 | | | |
| Steps a day, thousands | −0.05443 | −0.04873 | −0.03021 | −0.01582 |
| Time in bed, hours | | −0.0517 | −0.01826 | −0.02305 |
| SD of time in bed, hours | 0.29533 | | | |
| BMI | | | 0.04515 | 0.03042 |
| ln glucose, mg/dL | | | | 2.47615 |
| ln triglycerides, mg/dL | | | | 0.3321 |
| ln HDL, mg/dL | | | | −0.24954 |

- **Directions.** They match what other studies of Fitbit wearers found for high blood pressure: less of it with more
  steps [8], more with irregular sleep (odds × 1.56 per hour of SD [9]), more with a higher heart rate per step [10].
  Walking has trials behind it too: it lowered systolic pressure by 4.1 mmHg on average in 73 of them [12].
- **Time in bed, not asleep.** The study's sleep duration fits hours in bed, so that is what Pulse feeds in.
- **Weight and blood pressure.** Weight isn't an input. With BMI in, steps lose nearly all their pull (−0.19 to −0.03
  per SD) and resting heart rate half (0.24 to 0.12), while HRV and irregular nights keep theirs: part of what the watch
  says here is body weight. The card shows a weight change beside the signal instead, with what trials found: about 1
  mmHg of systolic pressure per kg lost (−1.05, 25 trials [11]).
- **Fasting glucose is part of HOMA-IR**, so the last formula is partly reading its own answer. It places a person
  better; it is not evidence that the watch does.

### The change

The difference between the two stretches' scores. Age and sex are the same on both sides and drop out. Insulin
resistance uses the weight formula when the person was weighed in both stretches and the profile has a height, else the
watch's. "Higher" or "Lower" needs both:

1. **Size:** odds of high blood pressure up by 25 %, or HOMA-IR by 15 % (`minChange`); downwards, 20 % and 13 %.
2. **Clarity:** the change is more than 3 standard errors from none (`minErrors`). The error comes from the days' own
   scatter (the delta method over each day's pull on the score, in closed form so the Health tab can do it on every
   open). It matched the one a bootstrap gives, within 4 % at the median.

Both come from a simulation of people whose habits don't change, built from the study's own day-to-day scatter. This many
of their months were called changed, when 0, 30 or 60 % of a day's deviation carries over to the next:

| | Full days: the month, the months before | 0 | 30 % | 60 % |
|---|---|---|---|---|
| Blood pressure | 30, 90 | 0 % | 1 % | 6 % |
| | 15, 90 | 1 % | 3 % | 10 % |
| | 15, 30 (the fewest) | 1 % | 3 % | 9 % |
| Insulin resistance | 30, 90 | 0 % | 1 % | 7 % |
| | 15, 90 | 0 % | 3 % | 12 % |
| | 15, 30 (the fewest) | 0 % | 3 % | 13 % |

How much really carries over isn't known; a day does resemble the one before it, which is why 1.645 standard errors, a
90 % range, won't do: at the fewest days it called up to one month in five changed. The stricter limit also misses more
changes that are real, above all for blood pressure. That is the side to err on for a card that can worry someone.

What it takes for one input alone to reach the sizes:

| | Blood pressure | Insulin resistance |
|---|---|---|
| Resting HR | +7.6 bpm | +5.0 bpm |
| Steps a day | −4,100 | −2,870 |
| HRV | halved | not an input |
| SD of time in bed | +0.76 h | not an input |
| BMI | not an input | +3.1 (weight formula) |

## How well it works

Five-fold cross-validation, 20 shuffles: every person is scored by formulas that never saw them.

| | People (with the condition) | AUROC | Without the watch | What the watch adds |
|---|---|---|---|---|
| Blood pressure | 1,104 (211) | 0.734 | 0.713 (age, sex) | likelihood ratio 34.7, p = 5.5e-7 |
| IR: watch | 1,099 (267) | 0.710 | 0.493 (age, sex) | R² of ln(HOMA-IR) 0.190, from −0.005 |
| IR: + weight | 1,099 (267) | 0.791 | 0.772 (age, sex, BMI) | R² 0.345, from 0.265 |
| IR: + fasting panel | 1,099 (267) | 0.885 | 0.883 (age, sex, BMI, the panel) | R² 0.605, from 0.583 |

How many in 100 had the condition, by third of the score (insulin resistance is HOMA-IR over 2.9, Google's cut):

| | Lower third | Middle third | Upper third |
|---|---|---|---|
| Blood pressure | 5 | 17 | 35 |
| IR: watch | 9 | 23 | 41 |
| IR: + weight | 6 | 18 | 49 |
| IR: + fasting panel | 1 | 16 | 56 |

AUROC by group, with the figure without the watch in brackets:

| | Blood pressure | IR: watch | IR: + weight | IR: + fasting panel |
|---|---|---|---|---|
| Women | 0.723 (0.691) | 0.692 (0.465) | 0.792 (0.781) | 0.905 (0.905) |
| Men | 0.737 (0.728) | 0.732 (0.508) | 0.791 (0.756) | 0.857 (0.848) |
| Under 45 | 0.677 (0.663) | 0.695 (0.457) | 0.791 (0.784) | 0.876 (0.876) |
| 45 and over | 0.629 (0.587) | 0.718 (0.495) | 0.788 (0.760) | 0.891 (0.887) |
| BMI under 30 | 0.733 (0.731) | 0.682 (0.551) | 0.723 (0.698) | 0.868 (0.866) |
| BMI 30 and over | 0.739 (0.719) | 0.653 (0.514) | 0.689 (0.633) | 0.844 (0.831) |
| White | 0.716 (0.701) | 0.728 (0.504) | 0.813 (0.792) | 0.892 (0.886) |
| Hispanic (about 60 people) | 0.823 (0.770) | 0.664 (0.395) | 0.645 (0.626) | 0.849 (0.830) |
| Black (43 people) | 0.683 (0.741) | 0.579 (0.515) | 0.639 (0.627) | 0.840 (0.882) |

The last two groups are too small to judge. The file labels nobody as Asian and leaves 147 people without a label, so
how well the formulas fit Asian people is unknown.

### The blood pressure signal is weak

- **Mostly age.** Age and sex alone reach 0.713; the watch takes it to 0.734.
- **Partly weight.** On top of age, sex and BMI the watch adds less (0.769 to 0.775, p = 0.001).
- **Little in leaner people.** Fitted on the 691 people with a BMI under 30, the watch adds hardly anything (0.726 to
  0.731, p = 0.02) and steps nothing at all (+0.02 per SD). What moves the card for someone lean is better read as a
  habit that changed than as a sign about blood pressure.
- **Small in mmHg.** Among 386 people on no blood pressure or heart medicine who reported a reading from the past week
  or month, one unit of score went with 2.4 mmHg of systolic pressure (t = 2.2). The smallest change the card calls one
  is worth about 0.5 mmHg. A "Higher" is a reason to look at sleep, steps and weight, or to take a reading; it is not a
  rise in blood pressure.

## On the screens

- **The card.** The level and its month; what moved it, strongest first, each input's value and its change; for blood
  pressure, where weight isn't an input, its change too; 12 months of the watch's own part of the score (age and sex left
  out, so the line isn't just ageing); the third of the study's people; and the line saying what it is not. The (i) says
  where the formula comes from, how often it is right, what a full day is, and the limits below.
- **Days so far, days to go.** A bar on the card and on the Health tab, always there: the full days the next level has,
  the days still to go, and its month. Without a level it comes first, under the earliest day the first one can show.
- **Third beside level.** "About the same" must not read as "all is well", so the third sits under it.
- **Blood pressure.** The card comes first. With no cuff reading at all the cuff's parts fold into one line.
- **Health tab.** `getSignalLevels` loads four to five months for both signals, apart from the other cards' query. The
  signals are hidden only until the first full day: without a cuff this card is the way to the Blood pressure page.
- **Coach.** `get_blood_pressure` and `get_labs` give the level, the inputs and which way each pushed ("no" when both
  values read the same), and the third, with the day counts and the fewest days to go when there is no level. They are
  told never to turn them into mmHg, HOMA-IR or a verdict.

## Limits

- Not a reading, a test or a diagnosis. Only a cuff measures blood pressure; only a blood test shows insulin resistance.
- **Between people, not within one.** The formulas compare different people. No study was found (December 2026) that
  tests whether a change in one person's watch values follows a change in their blood pressure or HOMA-IR.
- High blood pressure in the study is what people reported. Everyone lived in the US.
- Beta blockers and other medicines that slow the heart, illness and pregnancy move the inputs for other reasons. So does
  a new watch: another model can read HRV and resting heart rate differently, and the months before stay the old one's.
- Google publishes the data to demonstrate its study, not for clinical use.

## Fitting it again

1. Get `insulin_resistance_prediction/data/ir_prediction_data.pq` (Apache-2.0) from Google's repository [5] and turn it
   into a JSON array of rows with a parquet reader. Keep both **outside the repo**: they hold one row per participant.
2. `tsx scripts/fitWatchSignals.ts <rows.json>`. Each formula must pass its gate: an AUROC (0.70 for blood pressure;
   0.62, 0.68 and 0.76 for insulin resistance), the watch adding something (likelihood ratio p < 0.01, or 0.02 of R²),
   and the right signs.
3. Check the printed share of steady months called changed, at the app's own limits, against the table above.
4. Paste the printed `MODELS`, then update the golden values in `watchSignals.test.ts`, the tables here and the (i)
   texts in `src/i18n/locales/en/watchSignals.json`.

## Tests

`src/core/algorithms/watchSignals.test.ts` (scores of three made-up people worked out separately, thirds, signs, levels,
too small and too scattered a change, the error against a resampled one), `src/queries/watchSignals.test.ts` (days,
months, the days to go and that they come true, later days, weight, ages, sex, panels, the pages and the Health tab
agreeing over the demo seed), `src/coach/tools.test.ts` (what the coach is told) and `scripts/fitWatchSignals.test.ts`
(the regression, AUROC and cross-validation on made-up data with a known answer). No participant's row is in the repo.

## Sources

1. [Google: Blood Pressure Trends](https://healthapp.google/latest-news/blood-pressure/)
2. [WavesFM, arXiv 2605.09173](https://arxiv.org/abs/2605.09173)
3. [Google: Insulin Resistance Trends](https://healthapp.google/latest-news/insulin-resistance/)
4. [SensorFM, arXiv 2605.22759](https://arxiv.org/abs/2605.22759)
5. [WEAR-ME, Nature 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC13061641/) and
   [its open data and code](https://github.com/Google-Health/consumer-health-research/tree/main/insulin_resistance_prediction)
6. [Samsung: Blood Pressure Monitoring in the US](https://news.samsung.com/us/samsung-blood-pressure-monitoring-feature-available/)
7. [Apple: Hypertension Notifications Validation Paper](https://www.apple.com/sg/health/pdf/Hypertension_Notifications_Validation_Paper_September_2025.pdf)
8. [Steps and chronic disease in Fitbit wearers, Nature Medicine 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9671804/)
9. [Sleep and chronic disease in Fitbit wearers, Nature Medicine 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11405268/)
10. [Heart rate per step in Fitbit wearers, J Am Heart Assoc 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12184247/)
11. [Weight loss and blood pressure, Hypertension 2003](https://pubmed.ncbi.nlm.nih.gov/12975389/)
12. [Walking for hypertension, Cochrane review 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8128358/)
