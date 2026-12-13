import { describe, expect, it } from "vitest";
import { mortalityScore, phenoAge, phenoXb, type PhenoAgeInput } from "./phenoAge";

const BASE: PhenoAgeInput = { albuminGL: 42, creatinineUmolL: 80, glucoseMmolL: 5.3, crpMgDl: 0.2, lymphocytePct: 30, mcvFl: 90, rdwPct: 13, alpUL: 70, wbcK: 7, age: 50 };
/** The corrected equations exactly as printed (Liu 2018, PLoS Med e1002760), through M. */
const printed = (x: PhenoAgeInput) => 141.5 + Math.log(-0.00553 * Math.log(1 - mortalityScore(phenoXb(x)))) / 0.09165;

describe("Phenotypic Age", () => {
  it("matches the printed equations, and the hand-worked value", () => {
    // xb = −19.907 − 1.4112 + 0.76 + 1.03509 + 0.0954·ln 0.2 − 0.36 + 2.412 + 4.2978 + 0.1316 + 0.3878 + 4.02
    expect(phenoXb(BASE)).toBeCloseTo(-8.78745, 5);
    expect(mortalityScore(phenoXb(BASE))).toBeCloseTo(0.029654, 6);
    expect(phenoAge(BASE)).toBeCloseTo(46.566, 3);
    for (const age of [25, 40, 65, 80]) expect(phenoAge({ ...BASE, age })).toBeCloseTo(printed({ ...BASE, age }), 8);
  });

  it("moves with each marker in the direction of its weight", () => {
    const base = phenoAge(BASE);
    // A year of age adds 0.0804 / 0.09165 years.
    expect(phenoAge({ ...BASE, age: 51 }) - base).toBeCloseTo(0.0804 / 0.09165, 10);
    expect(phenoAge({ ...BASE, albuminGL: 46 })).toBeLessThan(base);
    expect(phenoAge({ ...BASE, rdwPct: 14.5 })).toBeGreaterThan(base);
    expect(phenoAge({ ...BASE, crpMgDl: 0.8 })).toBeGreaterThan(base);
    expect(phenoAge({ ...BASE, lymphocytePct: 40 })).toBeLessThan(base);
  });

  it("floors CRP before the log, so a below-detection result stays finite", () => {
    expect(Number.isFinite(phenoAge({ ...BASE, crpMgDl: 0 }))).toBe(true);
    expect(phenoAge({ ...BASE, crpMgDl: 0 })).toBe(phenoAge({ ...BASE, crpMgDl: 0.01 }));
  });
});
