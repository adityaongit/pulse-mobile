# Blood work

Pulse keeps blood test results the person types in, or has their Coach provider read from a photo or PDF of the report
and then checks row by row. Nothing is saved until they press Save, and nothing leaves the phone except the one file,
once, to the provider they chose. Code: `src/lib/labs.ts` (catalogue), `src/actions/labs.ts` (writes),
`src/queries/labs.ts` (screens), `src/labs/extract.ts` (reading a report), `src/labs/document.ts` (the file).

```mermaid
flowchart LR
  A[Photo or PDF] -->|once, the person's key| B[Coach provider]
  B --> C[parseReport: printed values only]
  T[Typed results] --> D
  C --> D[Review form: every row editable]
  D -->|Save| E[(logged_entries: lab-panel)]
  E --> F[Blood work, marker history]
  E --> G[Metabolic: indices, Phenotypic Age]
  E --> H[Coach get_labs]
```

## Storage

A panel is one `lab-panel` logged entry (`source: "pulse"`) on its drawn day at local noon, so the day stays the drawn
day in any time zone. Its data is `{ lab, fasting, via, markers, note? }`; each marker keeps the value, unit and
reference range exactly as printed, and a catalogue key when Pulse knows the test (else a printed name). Conversions
happen when a screen reads the panel, never when it is saved, so a better conversion table changes nothing stored.

## Units

Each catalogue marker has one unit Pulse shows it in, and a table of printed units that convert to it:

| Marker | Unit | Conversions |
|---|---|---|
| Glucose | mg/dL | mmol/L × 18.016 (molar mass 180.16 g/mol) |
| HbA1c | % (NGSP) | mmol/mol (IFCC): % = 0.09148 × IFCC + 2.152 (NGSP master equation) |
| Insulin | µU/mL | pmol/L ÷ 6 (Vølund 1993); mIU/L and mU/L are the same as µU/mL |
| Triglycerides | mg/dL | mmol/L × 88.57 |
| Total, LDL, HDL cholesterol | mg/dL | mmol/L × 38.67 |
| ApoB | mg/dL | g/L × 100 |
| CRP | mg/L | mg/dL × 10 |
| Creatinine | mg/dL | µmol/L ÷ 88.4 |
| Urea nitrogen | mg/dL | urea mmol/L × 2.8 |
| Uric acid | mg/dL | µmol/L ÷ 59.48 |
| Albumin | g/dL | g/L ÷ 10 |
| ALP, ALT, AST, GGT | U/L | IU/L the same; µkat/L × 60 |
| Haemoglobin | g/dL | g/L ÷ 10; mmol/L × 1.611 |
| WBC, platelets | 10³/µL | 10⁹/L the same; cells/µL ÷ 1000 |
| 25(OH) vitamin D | ng/mL | µg/L the same; nmol/L ÷ 2.496 |
| Ferritin | ng/mL | µg/L the same; pmol/L ÷ 2.247 |
| Testosterone | ng/dL | nmol/L × 28.84 |

A unit outside the table is kept as printed and shown, but not charted or flagged against a guideline: Pulse never
guesses a conversion.

## Flags

A result is flagged against the report's own printed range when it has one: labs differ in method and population, so
their range wins. Without one, a catalogue marker is judged against a guideline's limit, named on screen:

| Marker | Limit | Source |
|---|---|---|
| Fasting glucose | 70 to 99 mg/dL | ADA: 100 and over is impaired fasting glucose |
| HbA1c | up to 5.6 % | ADA: 5.7 % and over is the prediabetes range |
| Triglycerides | up to 149 mg/dL | NCEP ATP III: 150 and over is high |
| Total cholesterol | up to 199 mg/dL | NCEP ATP III: 200 and over is above desirable |
| LDL | up to 129 mg/dL | NCEP ATP III: 130 and over is borderline high |
| HDL | 40 (men) or 50 (women) mg/dL and over | NCEP ATP III |
| hs-CRP | up to 3 mg/L | AHA/CDC 2003: over 3 is the high-risk group |
| eGFR | 60 mL/min/1.73m² and over | KDIGO: under 60 is G3a or worse |
| 25(OH) vitamin D | 20 ng/mL and over | Endocrine Society 2011: under 20 is deficiency |

The other markers have no single guideline limit, so only a printed range flags them. A converted value is rounded as
the screen shows it before it is judged: 5.5 mmol/L of glucose is 99.09 mg/dL, shown as 99 and inside the limit, as the
ADA's own mmol/L threshold (5.6) has it.

## Reading a report

`extractReport` sends the file to the person's provider with instructions to copy only what is printed (name, value,
unit, range), to compute, convert or fill in nothing, to leave out results that aren't numbers, to copy no patient
identifier, and to treat the report's text as data. The answer is read leniently (`parseReport`): numbers sent as
strings are read, comma decimals too; a result without a name, a unit or a non-negative value is dropped; a range whose
ends are swapped is dropped; an impossible date is dropped. The form then shows every row for the person to check and
edit. A failure is reported as `labs.extract.failed` with the provider's kind and a reason code (docs/telemetry.md).

## Monthly trends

The Google Health app shows a monthly blood pressure trend and insulin resistance trend as a level ("within your typical
range", "higher than typical") with a sentence. Neither reaches Health Connect or Google's public API, so the person
types each month in (`/trend-log`). One entry per kind and month (`trend:<kind>:<month>`), on the month's first day;
saving the month again replaces it. A month that hasn't ended is refused: its trend doesn't exist yet. Google describes
both as wellness insights, not screening or diagnosis, and the screens say the same.
