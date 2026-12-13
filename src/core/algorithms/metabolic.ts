// Insulin-resistance surrogates from a fasting blood panel (docs/algorithms/metabolic.md). Pure: values come in the
// catalogue's units (src/lib/labs.ts: glucose, triglycerides and HDL in mg/dL, insulin in µU/mL), BMI in kg/m².
// None of these is a diagnosis: each cut-off below is the one a named study reported, shown as that study's.

/** TyG = ln(TG × FPG / 2), both mg/dL (Simental-Mendía 2008). */
export const tyg = (tgMgdl: number, glucoseMgdl: number) => Math.log((tgMgdl * glucoseMgdl) / 2);

/**
 * Guerrero-Romero 2010 (J Clin Endocrinol Metab 95:3347, PMID 20484475) found 4.68 the best cut-off against the clamp
 * (sensitivity 96.5%, specificity 85.0%), with the index computed as ln(TG × FPG)/2. On the ln(TG × FPG / 2) scale Pulse
 * shows, the same cut-off is 2 × 4.68 − ln 2.
 */
export const TYG_CUTOFF = 2 * 4.68 - Math.LN2;

/** TG / HDL, both mg/dL. */
export const tgHdl = (tgMgdl: number, hdlMgdl: number) => tgMgdl / hdlMgdl;
/** McLaughlin 2003 (Ann Intern Med 139:802, PMID 14623617): 3.0 in mg/dL units, in overweight adults (sensitivity 64%, specificity 68%). */
export const TG_HDL_CUTOFF = 3.0;

/** HOMA-IR = fasting insulin (µU/mL) × fasting glucose (mmol/L) / 22.5 (Matthews 1985). No single agreed cut-off. */
export const homaIr = (insulinUuMl: number, glucoseMgdl: number) => (insulinUuMl * (glucoseMgdl / 18.016)) / 22.5;

/** METS-IR = ln(2 × FPG + TG) × BMI / ln(HDL), mg/dL (Bello-Chavolla 2018). */
export const metsIr = (glucoseMgdl: number, tgMgdl: number, bmi: number, hdlMgdl: number) => (Math.log(2 * glucoseMgdl + tgMgdl) * bmi) / Math.log(hdlMgdl);
/** Bello-Chavolla 2018 (Eur J Endocrinol 178:533, PMID 29535168): the highest quartile, over 50.39, had the highest risk of type 2 diabetes (HR 3.91). */
export const METS_IR_TOP_QUARTILE = 50.39;

export const bmiOf = (kg: number, heightCm: number) => kg / (heightCm / 100) ** 2;

export type IndexKey = "tyg" | "tgHdl" | "homaIr" | "metsIr";
/**
 * One index for one panel. `value` is null when the panel can't give it: `missing` lists the markers it lacks, or
 * `need` says what else is wanted (a panel marked fasting, a weight and height for BMI).
 */
export type IndexResult = { key: IndexKey; value: number | null; missing: string[]; need: "fasting" | "bmi" | null; cutoff: number | null; above: boolean | null };

const INPUTS: Record<IndexKey, string[]> = {
  tyg: ["triglycerides", "glucose"],
  tgHdl: ["triglycerides", "hdl"],
  homaIr: ["insulin", "glucose"],
  metsIr: ["glucose", "triglycerides", "hdl"],
};
const CUTOFF: Record<IndexKey, number | null> = { tyg: TYG_CUTOFF, tgHdl: TG_HDL_CUTOFF, homaIr: null, metsIr: METS_IR_TOP_QUARTILE };
/** TG/HDL isn't a fasting measure in McLaughlin's use either, but triglycerides are: every index here wants a fasting draw. */
const FASTING: Record<IndexKey, boolean> = { tyg: true, tgHdl: true, homaIr: true, metsIr: true };

/**
 * The four indices from one panel's values (catalogue units, by marker key). `fasting` is the panel's own flag: an
 * index needs a panel marked fasting (null, not said, counts as not known).
 */
export function metabolicIndices(values: Readonly<Record<string, number>>, fasting: boolean | null, bmi: number | null): IndexResult[] {
  return (Object.keys(INPUTS) as IndexKey[]).map((key) => {
    const missing = INPUTS[key].filter((k) => !(values[k] > 0));
    const cutoff = CUTOFF[key];
    const none = (need: IndexResult["need"]): IndexResult => ({ key, value: null, missing, need, cutoff, above: null });
    if (missing.length) return none(null);
    if (FASTING[key] && fasting !== true) return none("fasting");
    const v = values;
    let value: number;
    if (key === "tyg") value = tyg(v.triglycerides, v.glucose);
    else if (key === "tgHdl") value = tgHdl(v.triglycerides, v.hdl);
    else if (key === "homaIr") value = homaIr(v.insulin, v.glucose);
    else {
      // ln(HDL) must be positive: HDL is mg/dL, so anything over 1 mg/dL is; a lower one is a typing error.
      if (!(bmi != null && bmi > 0)) return none("bmi");
      if (!(v.hdl > 1)) return { ...none(null), missing: ["hdl"] };
      value = metsIr(v.glucose, v.triglycerides, bmi, v.hdl);
    }
    return { key, value, missing, need: null, cutoff, above: cutoff == null ? null : value > cutoff };
  });
}
