// The yes/no factors a daily outcome is set against (src/core/algorithms/drivers.ts), lined up with each outcome day:
// a journal behaviour the day before, a short night (the one ending that morning), a harder or more stressful day
// before (above the person's own median over the window). Pulse-only. Used by home blood pressure and glucose.
import { driverEffects, type DriverDay, type DriverEffect } from "@/core/algorithms/drivers";
import { i18n } from "@/i18n/config";
import { behavior, englishBehaviorLabel } from "@/lib/behaviors";
import { addDays } from "@/lib/time";
import { dayStrainOf, finite, type DayRow } from "./common";
import type { QueryCtx } from "./ctx";

/** A night under this many minutes asleep is short (adults need 7 hours or more: AASM/SRS consensus, Watson 2015). */
export const SHORT_SLEEP_MIN = 7 * 60;

export type Factors = Map<string, Record<string, boolean | null>>;
/** An effect with the factor's name as shown. */
export type DriverRow = DriverEffect & { name: string };

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** A journal tag as shown (a default tag in the language in use, a typed one as typed), as journal.ts shows it. */
export const tagLabel = (tag: string, stored: string) => {
  const b = behavior(tag);
  return b && stored === englishBehaviorLabel(tag) ? b.label : stored;
};

/** Each day from `from` to `to`: its factors, from that day's night and the day before's journal, strain and stress. */
export async function factorDays(ctx: QueryCtx, rows: Map<string, DayRow>, from: string, to: string): Promise<{ factors: Factors; labels: Map<string, string> }> {
  const [journal, tags] = await Promise.all([ctx.store.allJournal(), ctx.store.journalTags()]);
  const answers = new Map<string, Record<string, boolean>>();
  for (const e of journal) {
    if (e.day < addDays(from, -1) || e.day > to) continue;
    answers.set(e.day, { ...answers.get(e.day), [`tag:${e.tag}`]: e.value > 0 });
  }
  const strain = (d: string) => dayStrainOf(rows.get(d)?.s1 ?? null);
  const stress = (d: string) => rows.get(d)?.stress?.average ?? null;
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const strainMid = median(days.map((d) => strain(addDays(d, -1))).filter(finite));
  const stressMid = median(days.map((d) => stress(addDays(d, -1))).filter(finite));

  const factors: Factors = new Map();
  for (const d of days) {
    const before = addDays(d, -1);
    const asleep = rows.get(d)?.sleep?.main?.asleepMin;
    const s = strain(before);
    const st = stress(before);
    factors.set(d, {
      ...answers.get(before),
      short_sleep: finite(asleep) ? asleep < SHORT_SLEEP_MIN : null,
      hard_day: finite(s) && strainMid != null ? s > strainMid : null,
      high_stress: finite(st) && stressMid != null ? st > stressMid : null,
    });
  }
  const labels = new Map<string, string>([
    ["short_sleep", i18n.t("drivers:factor.shortSleep")],
    ["hard_day", i18n.t("drivers:factor.hardDay")],
    ["high_stress", i18n.t("drivers:factor.highStress")],
  ]);
  for (const t of tags) labels.set(`tag:${t.tag}`, i18n.t("drivers:factor.tag", { label: tagLabel(t.tag, t.label) }));
  // An answer whose tag has no row (yet): the catalogue's name, else the key.
  for (const e of journal) if (!labels.has(`tag:${e.tag}`)) labels.set(`tag:${e.tag}`, i18n.t("drivers:factor.tag", { label: behavior(e.tag)?.label ?? e.tag }));
  return { factors, labels };
}

/** An outcome's values by day set against the factors; each effect with its name (a factor without one is dropped). */
export function driversOf(values: Map<string, number>, f: { factors: Factors; labels: Map<string, string> }, asOf: string, key: string): DriverRow[] {
  const days: DriverDay[] = [...values].map(([day, value]) => ({ day, value, factors: f.factors.get(day) ?? {} }));
  return driverEffects(days, asOf, key).flatMap((e) => {
    const name = f.labels.get(e.factor);
    return name ? [{ ...e, name }] : [];
  });
}
