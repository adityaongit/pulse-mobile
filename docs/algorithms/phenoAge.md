# Phenotypic Age

`src/core/algorithms/phenoAge.ts`. Levine et al. 2018 (Aging 10(4):573-91) fitted a Gompertz mortality model on NHANES
III to nine blood markers and age; Phenotypic Age is the age at which an average person's 10-year mortality risk equals
the risk the model gives. The published equations had errors, corrected in Liu et al. 2018 (PLoS Med, correction
e1002760, PMC6388911); Pulse uses the corrected ones.

## Inputs (Levine 2018, Table 1)

| Marker | Unit | From the catalogue |
|---|---|---|
| Albumin | g/L | g/dL × 10 |
| Creatinine | µmol/L | mg/dL × 88.4 |
| Glucose | mmol/L | mg/dL ÷ 18.016 |
| C-reactive protein | mg/dL, natural log | mg/L ÷ 10 |
| Lymphocytes | % | as is |
| Mean cell volume | fL | as is |
| Red cell distribution width | % | as is |
| Alkaline phosphatase | U/L | as is |
| White cells | 1000 cells/µL | as is |
| Age | years | the person's age on the newest panel's day |

## Equations

```
xb = −19.907 − 0.0336·albumin + 0.0095·creatinine + 0.1953·glucose + 0.0954·ln(CRP) − 0.0120·lymphocytes
     + 0.0268·MCV + 0.3306·RDW + 0.00188·ALP + 0.0554·WBC + 0.0804·age
M  = 1 − exp(−1.51714 · exp(xb) / 0.0076927)
PhenoAge = 141.50 + ln(−0.00553 · ln(1 − M)) / 0.09165
```

Because −ln(1 − M) is exactly 1.51714 · e^xb / 0.0076927, the code computes
`141.50 + (xb + ln(0.00553 · 1.51714 / 0.0076927)) / 0.09165`: the same number, without 1 − M rounding to 1 for a small
risk. pyaging (Kuo 2021, model card §4.3) uses the same closed form. CRP below 0.01 mg/dL (a report's "<0.1 mg/L") is
floored there before the log, as pyaging does.

**A variant.** The BioAge R package uses 141.50225, −0.0055305 and 0.090165 for the last step. Its results come out
about 1.5 years lower than the paper's for the same inputs; Pulse follows the paper and the correction.

## Tests

`phenoAge.test.ts`: a worked example (albumin 42 g/L, creatinine 80 µmol/L, glucose 5.3 mmol/L, CRP 0.2 mg/dL,
lymphocytes 30 %, MCV 90 fL, RDW 13 %, ALP 70 U/L, WBC 7, age 50) gives xb −8.78745, M 0.029654 and Phenotypic Age
46.57; the closed form matches the printed formula; each marker moves the age the way its sign says; the CRP floor
holds.

## On screen

"Blood age" on Metabolic health, with the years younger or older than the person's age, the day it is from, and how
many panels it combined. It is a research measure of mortality risk, not a diagnosis, and it is separate from Pulse Age
(the engine's, from the wearable): the screen shows both side by side and merges neither.
