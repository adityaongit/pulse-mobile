// Energy Bank's detail page (`/health/energy?d=`): the Home card's view model plus where the day's charge came from, its
// biggest drains with their spans, and how the level compares with the same hour on recent days. Pulse-only.
import { addDays } from "@/lib/time";
import type { Metric } from "@/lib/reasons";
import { dayStartOf, loadDays, loadSeries, ms, type QueryCtx, todayOf } from "./common";
import { energyBankVM } from "./home";
import type { EnergyBankVM } from "./types";

export type EnergyCharge = { kind: "sleep" | "nap" | "calm"; /** Epoch ms; null for calm time, spread over the day. */ start: number | null; end: number | null; amount: number };

export type EnergyDetailVM = {
  isToday: boolean;
  bank: Metric<EnergyBankVM>;
  /** Sleep, naps, then calm time (the rest of the day's charge); none with less than one point. */
  charges: EnergyCharge[];
  /** The three biggest drains, in time order, `amount` positive. */
  drains: (EnergyBankVM["drains"][number] & { end: number })[];
  /** Points above (positive) or below the level the same minute had on recent days; null with fewer than three. */
  versusUsual: number | null;
};

const USUAL_DAYS = 14;
const MIN_USUAL_DAYS = 3;

/** Points gained between two minutes of the stored level: the sum of its rises, as the engine counts charge. */
export function rises(series: (number | null)[], from: number, until: number): number {
  let sum = 0;
  let last: number | null = null;
  for (let m = Math.max(0, from); m < Math.min(until, series.length); m++) {
    const v = series[m];
    if (v == null) continue;
    if (last !== null && v > last) sum += v - last;
    last = v;
  }
  return sum;
}

export async function getEnergy(day: string, ctx: QueryCtx): Promise<EnergyDetailVM> {
  const isToday = day === todayOf(ctx);
  const back = Array.from({ length: USUAL_DAYS }, (_, k) => addDays(day, -(k + 1)));
  const [rows, series, ...earlier] = await Promise.all([loadDays(ctx, day, day), loadSeries(ctx, day, "energy_bank"), ...back.map((d) => loadSeries(ctx, d, "energy_bank"))]);
  const row = rows.get(day);
  const bank = energyBankVM(ctx, row, day, isToday, series);
  const eb = row?.energyBank;
  if (!eb || eb.value == null || !series) return { isToday, bank, charges: [], drains: [], versusUsual: null };

  const start = dayStartOf(ctx, day);
  const minute = (s: number) => Math.floor((s - start) / 60);
  const from = eb.from ?? eb.wake;
  const naps = eb.naps.filter((n) => n.end > from && n.start < eb.until);
  const charges: EnergyCharge[] = [];
  if (eb.wake > from) charges.push({ kind: "sleep", start: ms(from), end: ms(eb.wake), amount: Math.round(rises(series, minute(from), minute(eb.wake))) });
  for (const n of naps) charges.push({ kind: "nap", start: ms(n.start), end: ms(n.end), amount: Math.round(rises(series, minute(n.start), minute(n.end) + 1)) });
  const calm = Math.round(eb.charged) - charges.reduce((s, c) => s + c.amount, 0);
  if (calm >= 1) charges.push({ kind: "calm", start: null, end: null, amount: calm });

  const ends = new Map(eb.topDrains.map((d) => [ms(d.start), ms(d.end)]));
  const drains = (bank.value?.drains ?? [])
    .slice()
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    .slice(0, 3)
    .sort((a, b) => a.start - b.start)
    .map((d) => ({ ...d, amount: Math.abs(d.amount), end: ends.get(d.start) ?? d.start }));

  const at = Math.ceil((eb.until - start) / 60) - 1;
  const usual = earlier.flatMap((s) => (s?.[at] != null ? [s[at]!] : []));
  const versusUsual = usual.length >= MIN_USUAL_DAYS ? Math.round(eb.value - usual.reduce((a, b) => a + b, 0) / usual.length) : null;

  return { isToday, bank, charges: charges.filter((c) => c.amount > 0), drains, versusUsual };
}
