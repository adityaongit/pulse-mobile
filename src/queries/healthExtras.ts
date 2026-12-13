// The Health tab's Pulse-only cards (src/screens/health/HealthExtras.tsx): blood work, metabolic health, home blood
// pressure and glucose. One cheap read each; a card whose source has nothing shows only as the way in (blood work) or
// not at all.
import { homeCategory, homeWeek, type HomeCategory } from "@/core/algorithms/homeBp";
import { metabolicIndices } from "@/core/algorithms/metabolic";
import { addDays, localMidnight } from "@/lib/time";
import type { QueryCtx } from "./ctx";
import { cgmDays } from "./glucose";
import { homeReadings } from "./homeBp";
import { panelValues, readPanels } from "./labs";
import { trendLevelLabel, type TrendLevel } from "./log";
import { getTrends, phenoFrom } from "./metabolic";

export type HealthExtrasVM = {
  labs: { count: number; latestDay: string | null };
  metabolic: {
    pheno: { value: number; delta: number } | null;
    tyg: { value: number; above: boolean } | null;
    irTrend: { month: string; level: TrendLevel; label: string } | null;
  };
  /** The latest home week (null with no cuff reading); `need` counts its measured days when it falls short. */
  homeBp: { sys: number; dia: number; category: HomeCategory } | { need: number } | null;
  /** The last 14 days of a sensor, or 90 days of meter readings; null with none. */
  glucose: { kind: "cgm"; mean: number; inRange: number; days: number } | { kind: "spot"; count: number; fasting: number | null } | null;
};

export async function getHealthExtras(ctx: QueryCtx): Promise<HealthExtrasVM> {
  const [panels, { trends }] = await Promise.all([readPanels(ctx.store), getTrends(ctx)]);
  const pheno = phenoFrom(panels, ctx.profile.birthDate).value;
  let tyg: HealthExtrasVM["metabolic"]["tyg"] = null;
  for (const p of panels) {
    const r = metabolicIndices(panelValues(p), p.data.fasting, null).find((x) => x.key === "tyg");
    if (r?.value != null) {
      tyg = { value: r.value, above: !!r.above };
      break;
    }
  }
  const ir = trends.ir[0];
  return {
    labs: { count: panels.length, latestDay: panels[0]?.day ?? null },
    metabolic: { pheno: pheno ? { value: pheno.value, delta: pheno.delta } : null, tyg, irTrend: ir ? { month: ir.month, level: ir.level, label: trendLevelLabel(ir.level) } : null },
    homeBp: await homeBpTile(ctx),
    glucose: await glucoseTile(ctx),
  };
}

async function homeBpTile(ctx: QueryCtx): Promise<HealthExtrasVM["homeBp"]> {
  const readings = homeReadings((await ctx.store.allBloodPressure()).filter((r) => r.day <= ctx.today), ctx.timeZone);
  if (!readings.length) return null;
  const w = homeWeek(readings, ctx.today);
  if (w.status !== "ok") return { need: w.days };
  const sys = Math.round(w.mean.sys);
  const dia = Math.round(w.mean.dia);
  return { sys, dia, category: homeCategory(sys, dia, ctx.profile.display?.bp ?? "aha") };
}

async function glucoseTile(ctx: QueryCtx): Promise<HealthExtrasVM["glucose"]> {
  const tz = ctx.timeZone;
  const rows = (await ctx.store.glucoseReadings(localMidnight(addDays(ctx.today, -89), tz), localMidnight(addDays(ctx.today, 1), tz))).filter((r) => r.day <= ctx.today);
  if (!rows.length) return null;
  const sensor = cgmDays(rows);
  const from = addDays(ctx.today, -13);
  const recent = rows.filter((r) => sensor.has(r.day) && r.day >= from);
  if (recent.length) {
    const mean = recent.reduce((a, r) => a + r.mgdl, 0) / recent.length;
    return { kind: "cgm", mean, inRange: recent.filter((r) => r.mgdl >= 70 && r.mgdl <= 180).length / recent.length, days: new Set(recent.map((r) => r.day)).size };
  }
  const meter = rows.filter((r) => !sensor.has(r.day));
  const fasting = meter.filter((r) => r.relationToMeal === "FASTING");
  return { kind: "spot", count: meter.length, fasting: fasting.length ? fasting.reduce((a, r) => a + r.mgdl, 0) / fasting.length : null };
}
