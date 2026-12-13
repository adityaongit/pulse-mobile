// Phenotypic Age (Levine 2018, Aging 10:573; equations as corrected in Liu 2018, PLoS Med e1002760): the age at which an
// average person's 10-year mortality risk would match the risk nine blood markers and age give (docs/algorithms/
// phenoAge.md). Pure. Units are the paper's (Levine 2018, Table 1): albumin g/L, creatinine µmol/L, glucose mmol/L,
// CRP mg/dL (natural log), lymphocytes %, MCV fL, RDW %, ALP U/L, white cells 1000/µL, age in years.

export type PhenoAgeInput = {
  albuminGL: number;
  creatinineUmolL: number;
  glucoseMmolL: number;
  crpMgDl: number;
  lymphocytePct: number;
  mcvFl: number;
  rdwPct: number;
  alpUL: number;
  wbcK: number;
  age: number;
};

/** The catalogue markers (src/lib/labs.ts) the measure needs. */
export const PHENOAGE_MARKERS = ["albumin", "creatinine", "glucose", "crp", "lymphocyte_pct", "mcv", "rdw", "alp", "wbc"] as const;

/** CRP floor before the log: a report's "<0.2 mg/L" can't give ln(0). 0.01 mg/dL, as pyaging floors it. */
export const CRP_FLOOR_MG_DL = 0.01;

/** The Gompertz model's linear predictor. */
export function phenoXb(x: PhenoAgeInput): number {
  return (
    -19.907 -
    0.0336 * x.albuminGL +
    0.0095 * x.creatinineUmolL +
    0.1953 * x.glucoseMmolL +
    0.0954 * Math.log(Math.max(x.crpMgDl, CRP_FLOOR_MG_DL)) -
    0.012 * x.lymphocytePct +
    0.0268 * x.mcvFl +
    0.3306 * x.rdwPct +
    0.00188 * x.alpUL +
    0.0554 * x.wbcK +
    0.0804 * x.age
  );
}

/** M: the 10-year (120-month) mortality risk, 1 − exp(−1.51714 · e^xb / 0.0076927). */
export const mortalityScore = (xb: number) => 1 - Math.exp((-1.51714 * Math.exp(xb)) / 0.0076927);

/**
 * Phenotypic Age = 141.50 + ln(−0.00553 · ln(1 − M)) / 0.09165. Since −ln(1 − M) = 1.51714 · e^xb / 0.0076927 exactly,
 * the log is xb + ln(0.00553 · 1.51714 / 0.0076927): the same number without 1 − M rounding to 1 for small risks.
 */
export function phenoAge(x: PhenoAgeInput): number {
  return 141.5 + (phenoXb(x) + Math.log((0.00553 * 1.51714) / 0.0076927)) / 0.09165;
}
