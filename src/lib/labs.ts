// The blood markers Pulse knows (docs/algorithms/labs.md): each one's unit, how the units labs print convert to it,
// and, where a guideline defines one, a reference limit. A report's own printed range always beats the catalogue's:
// labs differ in method and population, so the catalogue only fills in when the report printed none.
import { i18n } from "@/i18n/config";

export const MARKER_GROUPS = ["metabolic", "lipids", "inflammation", "kidney", "liver", "blood", "vitamins", "hormones"] as const;
export type MarkerGroup = (typeof MARKER_GROUPS)[number];

/** A guideline's limit: below `low` or above `high` is outside it. `src` names the guideline (labs:source.<src>). */
export type RefLimit = { low?: number; high?: number; src: string };

export type MarkerDef = {
  key: string;
  group: MarkerGroup;
  /** The unit Pulse keeps and shows the marker in. */
  unit: string;
  /** Other printed units, normalised (normUnit), and how a value in them becomes `unit`. */
  units: Record<string, number | ((v: number) => number)>;
  /** Decimals shown. */
  decimals: number;
  /** A guideline limit, by sex when it differs. */
  ref?: RefLimit | { male: RefLimit; female: RefLimit };
};

// Conversion factors: glucose 18.016 mg/dL per mmol/L (molar mass 180.16 g/mol); triglycerides 88.57; cholesterol
// 38.67; creatinine 88.4 µmol/L per mg/dL; urea nitrogen 2.8 mg/dL per mmol/L of urea; uric acid 59.48 µmol/L per mg/dL;
// insulin 6 pmol/L per µU/mL (Vølund 1993); HbA1c from IFCC mmol/mol by the NGSP master equation (% = 0.09148 × IFCC
// + 2.152); haemoglobin 1.611 g/dL per mmol/L; 25(OH) vitamin D 2.496 nmol/L per ng/mL; testosterone 28.84 ng/dL per
// nmol/L; ferritin 2.247 pmol/L per ng/mL; ALP 60 U/L per µkat/L.
const MGDL_GLUCOSE = { "mg/dl": 1, "mmol/l": 18.016 };
const MGDL_CHOL = { "mg/dl": 1, "mmol/l": 38.67 };
const UL = { "u/l": 1, "iu/l": 1, "ukat/l": 60 };
const PER_UL = { "10^3/ul": 1, "x10^3/ul": 1, "10^9/l": 1, "x10^9/l": 1, "k/ul": 1, "thou/ul": 1, "10*3/ul": 1, "/ul": 0.001, "cells/ul": 0.001 };

export const MARKERS: readonly MarkerDef[] = [
  // Metabolic. Fasting glucose: ADA, 100 mg/dL and over is impaired fasting glucose; under 70 is low.
  { key: "glucose", group: "metabolic", unit: "mg/dL", units: MGDL_GLUCOSE, decimals: 0, ref: { low: 70, high: 99, src: "ada" } },
  // ADA: 5.7% and over is the prediabetes range.
  { key: "hba1c", group: "metabolic", unit: "%", units: { "%": 1, "mmol/mol": (v) => 0.09148 * v + 2.152 }, decimals: 1, ref: { high: 5.6, src: "ada" } },
  { key: "insulin", group: "metabolic", unit: "µU/mL", units: { "uu/ml": 1, "uiu/ml": 1, "miu/l": 1, "mu/l": 1, "pmol/l": 1 / 6 }, decimals: 1 },
  // Lipids: NCEP ATP III. Triglycerides 150+ high; total cholesterol 200+ above desirable; LDL 130+ borderline high;
  // HDL under 40 (men) or 50 (women) low.
  { key: "triglycerides", group: "lipids", unit: "mg/dL", units: { "mg/dl": 1, "mmol/l": 88.57 }, decimals: 0, ref: { high: 149, src: "atp3" } },
  { key: "total_cholesterol", group: "lipids", unit: "mg/dL", units: MGDL_CHOL, decimals: 0, ref: { high: 199, src: "atp3" } },
  { key: "ldl", group: "lipids", unit: "mg/dL", units: MGDL_CHOL, decimals: 0, ref: { high: 129, src: "atp3" } },
  { key: "hdl", group: "lipids", unit: "mg/dL", units: MGDL_CHOL, decimals: 0, ref: { male: { low: 40, src: "atp3" }, female: { low: 50, src: "atp3" } } },
  { key: "apob", group: "lipids", unit: "mg/dL", units: { "mg/dl": 1, "g/l": 100 }, decimals: 0 },
  // hs-CRP: AHA/CDC 2003, over 3 mg/L is the high-risk group.
  { key: "crp", group: "inflammation", unit: "mg/L", units: { "mg/l": 1, "mg/dl": 10 }, decimals: 2, ref: { high: 3, src: "aha" } },
  { key: "creatinine", group: "kidney", unit: "mg/dL", units: { "mg/dl": 1, "umol/l": 1 / 88.4 }, decimals: 2 },
  // KDIGO: under 60 is category G3a or worse.
  { key: "egfr", group: "kidney", unit: "mL/min/1.73m²", units: { "ml/min/1.73m2": 1, "ml/min/1.73m²": 1, "ml/min": 1 }, decimals: 0, ref: { low: 60, src: "kdigo" } },
  { key: "bun", group: "kidney", unit: "mg/dL", units: { "mg/dl": 1, "mmol/l": 2.8 }, decimals: 0 },
  { key: "uric_acid", group: "kidney", unit: "mg/dL", units: { "mg/dl": 1, "umol/l": 1 / 59.48 }, decimals: 1 },
  { key: "albumin", group: "liver", unit: "g/dL", units: { "g/dl": 1, "g/l": 0.1 }, decimals: 1 },
  { key: "alp", group: "liver", unit: "U/L", units: UL, decimals: 0 },
  { key: "alt", group: "liver", unit: "U/L", units: UL, decimals: 0 },
  { key: "ast", group: "liver", unit: "U/L", units: UL, decimals: 0 },
  { key: "ggt", group: "liver", unit: "U/L", units: UL, decimals: 0 },
  { key: "wbc", group: "blood", unit: "10³/µL", units: PER_UL, decimals: 1 },
  { key: "lymphocyte_pct", group: "blood", unit: "%", units: { "%": 1 }, decimals: 1 },
  { key: "mcv", group: "blood", unit: "fL", units: { fl: 1, um3: 1 }, decimals: 1 },
  { key: "rdw", group: "blood", unit: "%", units: { "%": 1 }, decimals: 1 },
  { key: "hemoglobin", group: "blood", unit: "g/dL", units: { "g/dl": 1, "g/l": 0.1, "mmol/l": 1.611 }, decimals: 1 },
  { key: "platelets", group: "blood", unit: "10³/µL", units: PER_UL, decimals: 0 },
  // 25(OH) vitamin D: Endocrine Society 2011, under 20 ng/mL is deficiency.
  { key: "vitamin_d", group: "vitamins", unit: "ng/mL", units: { "ng/ml": 1, "ug/l": 1, "nmol/l": 1 / 2.496 }, decimals: 0, ref: { low: 20, src: "endocrine" } },
  { key: "ferritin", group: "vitamins", unit: "ng/mL", units: { "ng/ml": 1, "ug/l": 1, "pmol/l": 1 / 2.247 }, decimals: 0 },
  { key: "tsh", group: "hormones", unit: "mIU/L", units: { "miu/l": 1, "uiu/ml": 1, "mu/l": 1 }, decimals: 2 },
  { key: "testosterone", group: "hormones", unit: "ng/dL", units: { "ng/dl": 1, "nmol/l": 28.84 }, decimals: 0 },
];

const BY_KEY = new Map(MARKERS.map((m) => [m.key, m]));
export const markerOf = (key: string | null | undefined): MarkerDef | null => (key ? (BY_KEY.get(key) ?? null) : null);

/** A printed unit as the tables key it: lower case, no spaces, µ and μ as u, "mcg" as ug, superscripts as ^n. */
export function normUnit(unit: string): string {
  return unit
    .trim()
    .toLowerCase()
    .replace(/[µμ]/g, "u")
    .replace(/mcg/g, "ug")
    .replace(/\s+/g, "")
    .replace(/×/g, "x")
    .replace(/³/g, "^3")
    .replace(/⁹/g, "^9")
    .replace(/10e/g, "10^")
    .replace(/x10(?=\d)/g, "x10^")
    .replace(/^10(?=\d)/, "10^");
}

/** A value in a printed unit, in the marker's own unit; null when the unit is one Pulse can't convert. */
export function toMarkerUnit(def: MarkerDef, value: number, unit: string): number | null {
  if (!Number.isFinite(value)) return null;
  const u = normUnit(unit);
  if (u === normUnit(def.unit)) return value;
  const f = def.units[u];
  if (f === undefined) return null;
  return typeof f === "number" ? value * f : f(value);
}

/** The guideline limit for a profile's sex (the male limit when the sex is unknown). */
export function refFor(def: MarkerDef, sex: string | null | undefined): RefLimit | null {
  if (!def.ref) return null;
  return "src" in def.ref ? def.ref : sex === "female" ? def.ref.female : def.ref.male;
}

export type Flag = "low" | "high" | null;
/**
 * Against the report's printed range when it has one, else the guideline limit. Bounds are inclusive. With `decimals`
 * the value is first rounded as the screen shows it, so a converted value can't cross a limit the reader can't see
 * (5.5 mmol/L of glucose is 99.09 mg/dL, shown and judged as 99).
 */
export function flagOf(value: number, printed: { low?: number | null; high?: number | null } | null, ref: RefLimit | null, decimals?: number): Flag {
  const v = decimals == null ? value : Math.round(value * 10 ** decimals) / 10 ** decimals;
  const low = printed?.low ?? (printed?.high == null ? ref?.low : undefined);
  const high = printed?.high ?? (printed?.low == null ? ref?.high : undefined);
  if (low != null && v < low) return "low";
  if (high != null && v > high) return "high";
  return null;
}

/** The marker's name in the language in use; a marker the catalogue doesn't know keeps its printed name. */
export const markerLabel = (key: string | null, printed?: string) =>
  key && BY_KEY.has(key) ? (i18n.t(`labs:marker.${key}` as never) as unknown as string) : (printed ?? "");
