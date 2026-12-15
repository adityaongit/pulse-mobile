# Metabolic health

Health › Metabolic health (`/health/metabolic`, `src/queries/metabolic.ts`) puts together the watch's insulin resistance
signal, which needs no blood test ([watch-signals.md](watch-signals.md)), what the blood panels say about insulin
resistance, a blood-based age, the Google Health app's monthly trends, and the months the wearable measured. Everything is
computed when the screen opens from what is stored; nothing goes through the pipeline, so
`SCORING_VERSION` is unchanged. None of it is a diagnosis: each cut-off is shown as the study's that reported it.

## Insulin-resistance indices

`src/core/algorithms/metabolic.ts`. Inputs are the catalogue's units (`docs/algorithms/labs.md`): glucose,
triglycerides and HDL in mg/dL, insulin in µU/mL. Every index needs a panel marked fasting: the formulas were derived on
fasting samples, and a fed triglyceride can double. The screen shows the newest panel that gives any index; when none
does, the newest panel with what it lacks ("Needs insulin", "Needs a panel marked fasting").

| Index | Formula | Cut-off shown | Source |
|---|---|---|---|
| TyG | ln(TG × FPG / 2) | 8.67 | Simental-Mendía 2008 (formula); Guerrero-Romero 2010 (cut-off) |
| TG/HDL | TG / HDL | 3.0 | McLaughlin 2003 |
| HOMA-IR | insulin × glucose (mmol/L) / 22.5 | none | Matthews 1985 |
| METS-IR | ln(2 × FPG + TG) × BMI / ln(HDL) | 50.39 | Bello-Chavolla 2018 |

- **TyG.** Guerrero-Romero et al. 2010 (J Clin Endocrinol Metab 95(7):3347-51, PMID 20484475) compared the index with
  the hyperinsulinaemic-euglycaemic clamp and found 4.68 the best cut-off (sensitivity 96.5 %, specificity 85.0 %, AUC
  0.858). They computed it as ln(TG × FPG) / 2; Pulse shows the more common ln(TG × FPG / 2), on which the same cut-off
  is 2 × 4.68 − ln 2 = 8.667. A systematic review (Sánchez-García et al. 2020, PMC7085845) found no standardised
  cut-off: studies range from 4.43 to 4.78 on the halved scale, so the screen names the study.
- **TG/HDL.** McLaughlin et al. 2003 (Ann Intern Med 139(10):802-9, PMID 14623617): 3.0 in mg/dL (1.8 in mmol/L), in
  overweight adults, sensitivity 64 % and specificity 68 %.
- **HOMA-IR.** Matthews et al. 1985 (Diabetologia 28(7):412-9, PMID 3899825). The model's reference adult is 1.0; there
  is no agreed cut-off, so none is drawn. Insulin in pmol/L is divided by 6 first (Vølund 1993).
- **METS-IR.** Bello-Chavolla et al. 2018 (Eur J Endocrinol 178(5):533-44, PMID 29535168). People in the top quartile
  (over 50.39) had the highest adjusted risk of incident type 2 diabetes (HR 3.91, 95 % CI 2.25-6.81). BMI comes from
  the weight nearest the draw within 30 days (Health Connect, or logged in Pulse) and the profile's height; without
  both, the index says what it needs. HDL of 1 mg/dL or less gives no index (its log is the divisor).

## Phenotypic Age

`docs/algorithms/phenoAge.md`. The nine markers may come from different panels, as long as all were drawn within 90 days
of the newest; the age is the person's age on the newest of those days. The screen shows it beside the person's age and
the latest Pulse Age (the engine's, from the wearable, within 14 days), as two different measures.

## Google Health monthly trends

The levels the person typed in (`docs/algorithms/labs.md` › Monthly trends), newest first, linked to `/trend-log`.

## Months

The last 12 months, this one first. For each, the wearable's means over the days that have each value: steps, hours
asleep (main sleep), resting heart rate, HRV, VO2 max, weight and strain, and the days the journal logged alcohol, beside
that month's insulin-resistance and blood-pressure trend levels.

**Higher against typical.** With at least three months the trend called higher and three it called typical (and
wearable data in each), the screen sets the two groups' means side by side, field by field. Below that it says how many
of each it has. A year gives 12 points at most, so this is a pattern to look at, not an association test, and the
screen says so.

```mermaid
flowchart TD
  P[(lab-panel entries)] --> I[Indices: newest fasting panel]
  P --> A[Phenotypic Age: 9 markers within 90 days]
  W[(Weights)] --> I
  T[(bp-trend, ir-trend)] --> M[12 months]
  D[(Days: steps, sleep, RHR, HRV, VO2 max, strain, journal)] --> M
  M --> C{3 higher and 3 typical?}
  C -->|yes| R[Means side by side]
  C -->|no| N[Counts so far]
```
