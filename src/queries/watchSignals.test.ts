// The watch signals from loaded days: which days and months count, how many the next level still needs, what each formula
// may read, and that a later day never changes an earlier month (src/queries/watchSignals.ts). Then the pages' queries over the scored demo seed.
import { beforeAll, describe, expect, it } from "vitest";
import { MemoryStore } from "@/data/memory";
import { seedDemo } from "@/data/seed";
import type { Profile } from "@/data/types";
import { addDays } from "@/lib/time";
import { runPipeline } from "@/pipeline";
import type { DayRow } from "./common";
import type { QueryCtx } from "./ctx";
import { getHomeBp } from "./homeBp";
import type { LabPanel } from "./labs";
import { getMetabolic } from "./metabolic";
import { getSignalLevels, watchSignal, type WatchSignalVM } from "./watchSignals";

type Day = { rhr: number | null; hrv: number | null; steps: number | null; bedH: number | null; wornMin: number; kg: number | null };
const USUAL: Day = { rhr: 58, hrv: 36, steps: 8000, bedH: 7.5, wornMin: 1300, kg: null };
const WORSE: Partial<Day> = { rhr: 61, hrv: 32, steps: 6100 };
const PERSON = { birthDate: "1980-06-15", sex: "male", heightCm: 175 } as const;

const rowOf = (day: string, v: Partial<Day>): DayRow => {
  const d = { ...USUAL, ...v };
  return {
    day,
    // Pulse's own estimate from the night, there on every day and never to be read.
    rhr: 50,
    s1: { hrMinutesAm: d.wornMin / 2, hrMinutesPm: d.wornMin / 2 },
    sleep: { main: d.bedH === null ? null : { inBedMin: d.bedH * 60 } },
    metrics: { rhrBpm: d.rhr, hrvMs: d.hrv, steps: d.steps, weightKg: d.kg },
  } as unknown as DayRow;
};
/** Every day from `from` to `to`, usual ones unless `v` says otherwise. */
const span = (from: string, to: string, v: (day: string) => Partial<Day> = () => ({})) => {
  const out = new Map<string, DayRow>();
  for (let d = from; d <= to; d = addDays(d, 1)) out.set(d, rowOf(d, v(d)));
  return out;
};
const inMonth = (m: string) => (d: string) => d.startsWith(m);
const panel = (day: string, fasting: boolean | null, hdl = 42): LabPanel => ({
  id: day,
  day,
  ts: 0,
  source: "pulse",
  data: { lab: null, fasting, via: "manual", markers: [{ key: "glucose", value: 102, unit: "mg/dL" }, { key: "triglycerides", value: 150, unit: "mg/dL" }, { key: "hdl", value: hdl, unit: "mg/dL" }] },
});

describe("which days and months count", () => {
  it("sets the last full month against the three before it, until this one has 15 full days", () => {
    const rows = span("2026-08-01", "2026-12-20");
    expect(watchSignal("bp", rows, PERSON, "2026-12-15")).toMatchObject({ month: "2026-11", soFar: false, from: "2026-08", to: "2026-10", days: 30, daysBefore: 92, level: "same" });
    // On the 16th there are 15 days behind today, which itself never counts.
    expect(watchSignal("bp", rows, PERSON, "2026-12-16")).toMatchObject({ month: "2026-12", soFar: true, from: "2026-09", to: "2026-11", days: 15, daysBefore: 91, level: "same" });
  });

  it("says how many days there are when there are too few", () => {
    const few = watchSignal("bp", span("2026-12-01", "2026-12-10"), PERSON, "2026-12-10");
    expect(few).toMatchObject({ month: "2026-12", soFar: true, days: 9, daysBefore: 0, level: null, inputs: [], study: null });
    expect(few.history).toEqual(Array(12).fill(null));
    // Enough for the study's thirds, not yet for a comparison with the person's own months.
    const month = watchSignal("bp", span("2026-11-12", "2026-12-20"), PERSON, "2026-12-20");
    expect(month).toMatchObject({ days: 19, daysBefore: 19, level: null });
    expect(month.study).toMatchObject({ model: "bp" });
    expect(watchSignal("bp", new Map(), PERSON, "2026-12-10")).toMatchObject({ month: "2026-12", days: 0, level: null, study: null });
    // 30 full days to compare with are enough, 29 aren't.
    const since = (day: string) => watchSignal("bp", span(day, "2026-12-20"), PERSON, "2026-12-20");
    expect(since("2026-11-01")).toMatchObject({ daysBefore: 30, level: "same" });
    expect(since("2026-11-02")).toMatchObject({ daysBefore: 29, level: null });
  });

  it("counts only full days: worn 12 hours, 100 steps, and the watch's resting heart rate, an HRV and a night", () => {
    const short: Partial<Day>[] = [{ wornMin: 719 }, { steps: 99 }, { steps: null }, { rhr: null }, { hrv: null }, { hrv: 0 }, { bedH: null }];
    const rows = span("2026-08-01", "2026-12-04", (d) => (d.startsWith("2026-11") ? (short[Number(d.slice(8)) - 1] ?? {}) : {}));
    expect(watchSignal("bp", rows, PERSON, "2026-12-05").days).toBe(30 - short.length);
    const edge = span("2026-11-01", "2026-11-30", () => ({ wornMin: 720, steps: 100 }));
    expect(watchSignal("bp", edge, PERSON, "2026-12-05").days).toBe(30);
  });
});

describe("the days the next level has and needs", () => {
  const next = (rows: Map<string, DayRow>, today: string) => watchSignal("bp", rows, PERSON, today).next;

  it("are this month's own while last month's level shows, and none once this month has one", () => {
    const rows = span("2026-08-01", "2027-01-10");
    expect(next(rows, "2026-12-01")).toEqual({ month: "2026-12", day: "2026-12-16", have: 0, toGo: 15 });
    expect(next(rows, "2026-12-09")).toEqual({ month: "2026-12", day: "2026-12-16", have: 8, toGo: 7 });
    expect(next(rows, "2026-12-15")).toEqual({ month: "2026-12", day: "2026-12-16", have: 14, toGo: 1 });
    expect(next(rows, "2026-12-16")).toEqual({ month: "2026-12", day: "2026-12-16", have: 15, toGo: 0 });
    // Too few days are left in December for its 15: January's, which has none yet.
    const off = span("2026-08-01", "2026-12-24", (d) => (d > "2026-12-03" ? { hrv: null } : {}));
    expect(next(off, "2026-12-25")).toEqual({ month: "2027-01", day: "2027-01-16", have: 0, toGo: 22 });
  });

  it("are all the first one can use while there is no level", () => {
    // The whole of December is enough to compare January with; from the 10th it isn't, and February is the first.
    expect(next(span("2026-12-01", "2026-12-09"), "2026-12-10")).toEqual({ month: "2027-01", day: "2027-01-16", have: 9, toGo: 37 });
    expect(next(new Map(), "2026-12-10")).toEqual({ month: "2027-02", day: "2027-02-16", have: 0, toGo: 68 });
    // 19 days of November and 19 of December so far.
    expect(next(span("2026-11-12", "2026-12-19"), "2026-12-20")).toEqual({ month: "2027-01", day: "2027-01-16", have: 38, toGo: 27 });
  });

  it("run out on the day the level shows, when every day is a full one", () => {
    for (const from of ["2026-11-01", "2026-11-12", "2026-12-01", "2026-12-02", "2027-01-31"]) {
      const rows = span(from, "2027-04-30");
      const first = next(rows, from);
      for (let today = from, toGo = first.toGo; toGo >= 0; today = addDays(today, 1), toGo--) {
        const s = watchSignal("bp", rows, PERSON, today);
        expect([s.level !== null, s.next.day, s.next.toGo], `${from} at ${today}`).toEqual([toGo === 0, first.day, toGo]);
      }
    }
  });
});

describe("the level", () => {
  const nov = inMonth("2026-11");
  const worse = span("2026-08-01", "2026-12-04", (d) => (nov(d) ? WORSE : {}));

  it("turns higher on fewer steps, a faster resting heart rate and a lower HRV, and names them as shown", () => {
    const bp = watchSignal("bp", worse, PERSON, "2026-12-05");
    expect(bp.level).toBe("higher");
    expect(bp.inputs.slice(0, 3)).toEqual([
      { key: "steps", now: expect.closeTo(6100, 6), before: expect.closeTo(8000, 6), up: true },
      { key: "rhr", now: 61, before: 58, up: true },
      { key: "hrv", now: expect.closeTo(32, 6), before: expect.closeTo(36, 6), up: true },
    ]);
    expect(watchSignal("ir", worse, PERSON, "2026-12-05").level).toBe("higher");
    const better = span("2026-08-01", "2026-12-04", (d) => (nov(d) ? { rhr: 54, hrv: 42, steps: 11000 } : {}));
    expect(watchSignal("bp", better, PERSON, "2026-12-05").level).toBe("lower");
    expect(watchSignal("ir", better, PERSON, "2026-12-05").level).toBe("lower");
  });

  it("never changes once the month is over, whatever comes after it", () => {
    const then = watchSignal("ir", worse, PERSON, "2026-12-05");
    const later = new Map([...worse, ...span("2026-12-05", "2026-12-14", () => ({ rhr: 80, steps: 2000, kg: 120 }))]);
    expect(watchSignal("ir", later, PERSON, "2026-12-15", [panel("2026-12-10", true)])).toEqual({ ...then, next: expect.anything() });
  });

  it("reads weight only when both stretches have one, and only for insulin resistance", () => {
    const heavier = span("2026-08-01", "2026-12-04", (d) => ({ kg: d.endsWith("-03") ? (nov(d) ? 92 : 80) : null }));
    const ir = watchSignal("ir", heavier, PERSON, "2026-12-05");
    expect(ir).toMatchObject({ level: "higher", weight: null });
    expect(ir.inputs[0]).toEqual({ key: "weight", now: 92, before: 80, up: true });
    // Blood pressure shows it beside the signal and leaves it out of the formula.
    const bp = watchSignal("bp", heavier, PERSON, "2026-12-05");
    expect(bp).toMatchObject({ level: "same", weight: { now: 92, before: 80 } });
    expect(bp.inputs.some((i) => i.key === "weight")).toBe(false);
    // One weigh-in, or no height: the watch alone.
    const once = span("2026-08-01", "2026-12-04", (d) => ({ kg: d === "2026-11-03" ? 92 : null }));
    for (const s of [watchSignal("ir", once, PERSON, "2026-12-05"), watchSignal("ir", heavier, { ...PERSON, heightCm: null }, "2026-12-05")]) {
      expect(s).toMatchObject({ level: "same", weight: null });
      expect(s.inputs.some((i) => i.key === "weight")).toBe(false);
    }
  });
});

describe("the study's thirds", () => {
  const rows = span("2026-08-01", "2026-12-04");
  const at = (p: Partial<Profile>, panels?: LabPanel[], r = rows) => watchSignal("ir", r, { ...PERSON, ...p }, "2026-12-05", panels).study;

  it("are for the study's ages only", () => {
    expect(at({ birthDate: "2006-01-01" })).toBeNull();
    expect(at({ birthDate: "2005-11-30" })).not.toBeNull();
    expect(at({ birthDate: "1945-12-01" })).not.toBeNull();
    expect(at({ birthDate: "1945-11-30" })).toBeNull();
  });

  it("use weight, then a fasting panel from the year up to the month, when there are any", () => {
    const weighed = span("2026-08-01", "2026-12-04", (d) => ({ kg: d === "2026-09-10" ? 120 : d === "2026-10-20" ? 90 : null }));
    expect(at({})).toMatchObject({ model: "irWatch", panelDay: null });
    // October's 90 kg, not September's 120, which would be the upper third.
    expect(at({}, [], weighed)).toMatchObject({ model: "irWeight", panelDay: null, third: 1 });
    expect(at({ heightCm: null }, [panel("2026-10-01", true)], weighed)).toMatchObject({ model: "irWatch", panelDay: null });
    expect(at({}, [panel("2026-10-01", true)], weighed)).toMatchObject({ model: "irLabs", panelDay: "2026-10-01" });
    // Not fasting, drawn after the month, too old, or short of a marker: left out.
    for (const p of [panel("2026-10-01", null), panel("2026-12-02", true), panel("2025-11-30", true), panel("2026-10-01", true, 0)]) expect(at({}, [p], weighed)?.model).toBe("irWeight");
    expect(at({}, [panel("2025-12-01", true)], weighed)?.model).toBe("irLabs");
  });

  it("put a woman lower than a man for blood pressure on the same days", () => {
    const bp = (sex: Profile["sex"]) => watchSignal("bp", rows, { ...PERSON, birthDate: "1976-06-15", sex }, "2026-12-05").study?.third;
    expect([bp("female"), bp("male")]).toEqual([0, 1]);
  });

  it("put someone who moves more lower", () => {
    const active = span("2026-11-01", "2026-12-04", () => ({ rhr: 48, hrv: 70, steps: 14000 }));
    const still = span("2026-11-01", "2026-12-04", () => ({ rhr: 78, hrv: 18, steps: 2500 }));
    expect(at({}, [], active)?.third).toBe(0);
    expect(at({}, [], still)?.third).toBe(2);
  });
});

describe("the year's line", () => {
  it("has 12 months ending with the one shown, oldest first, a gap where days are short", () => {
    const rows = span("2025-12-01", "2026-12-04", (d) => (d.startsWith("2026-03") && Number(d.slice(8)) > 14 ? { hrv: null } : d.startsWith("2026-11") ? WORSE : {}));
    const { history } = watchSignal("bp", rows, PERSON, "2026-12-05");
    expect(history).toHaveLength(12);
    expect(history.map((v) => v === null)).toEqual([false, false, false, true, ...Array(8).fill(false)]);
    expect(history[11]!).toBeGreaterThan(history[10]!);
    expect(history[0]).toBeCloseTo(history[10]!, 10);
  });
});

describe("over the demo seed", () => {
  const TZ = "Asia/Kolkata";
  const TODAY = "2026-10-20";
  const NOW = Date.parse(`${TODAY}T14:00:00+05:30`) / 1000;
  let ctx: QueryCtx;
  beforeAll(async () => {
    const store = new MemoryStore();
    const profile: Profile = { birthDate: "1990-01-01", sex: "male", maxHr: null, heightCm: 178, timeZone: TZ };
    await seedDemo(store, { today: TODAY, timeZone: TZ, now: NOW });
    await runPipeline(store, profile, { today: TODAY });
    ctx = { store, profile, timeZone: TZ, today: TODAY, now: NOW, sync: { lastSyncTs: NOW, firstDay: addDays(TODAY, -179), lastError: null } };
  });

  const pagesAt = async (at: QueryCtx) => ({ bp: (await getHomeBp(at)).signal, ir: (await getMetabolic(at)).signal });
  const summary = ({ level, month, soFar, next }: WatchSignalVM) => ({ level, month, soFar, next });

  it("gives both signals from the watch alone, the same on the Health tab and on the pages", async () => {
    const levels = await getSignalLevels(ctx);
    const pages = await pagesAt(ctx);
    for (const kind of ["bp", "ir"] as const) {
      const s = pages[kind];
      expect(s).toMatchObject({ kind, month: "2026-10", soFar: true, from: "2026-07", to: "2026-09" });
      expect(s.level, kind).not.toBeNull();
      expect(levels[kind], kind).toEqual(summary(s));
      // 180 days reach back to 24 April: May is the first month with enough of them.
      expect(s.history.map((v) => v !== null), kind).toEqual([...Array(6).fill(false), ...Array(6).fill(true)]);
      expect(s.study?.per100, kind).toBeGreaterThan(0);
    }
  });

  it("counts the full days on the Health tab while there is no level, and has nothing to say before the first", async () => {
    // The seed starts on 24 April: 7 days of it, then the 9 of May that are over.
    const short = { level: null, month: "2026-05", soFar: true, next: { month: "2026-06", day: "2026-06-16", have: 16, toGo: 37 } };
    expect(await getSignalLevels({ ...ctx, today: "2026-05-10" })).toEqual({ bp: short, ir: short });
    expect(await getSignalLevels({ ...ctx, today: "2026-04-24" })).toEqual({ bp: null, ir: null });
  });

  it("agrees early in a month too, when last month shows and weight moves it", async () => {
    // Higher only against all three months and with the height: without June's 60 kg, or without BMI, it is the same.
    const kg: Record<string, number> = { "2026-06-25": 60, "2026-07-25": 90, "2026-08-24": 90, "2026-09-23": 95 };
    await ctx.store.upsertMetrics((await ctx.store.allMetrics()).filter((m) => kg[m.day]).map((m) => ({ ...m, weightKg: kg[m.day] })));
    await ctx.store.addLoggedEntries([{ ...panel("2026-08-20", true), type: "lab-panel", createdAt: NOW }]);
    const early = { ...ctx, today: "2026-10-05" };
    const pages = await pagesAt(early);
    expect(pages.ir).toMatchObject({ month: "2026-09", soFar: false, level: "higher", next: { month: "2026-10", have: 4, toGo: 11 }, study: { model: "irLabs", panelDay: "2026-08-20" } });
    expect(pages.ir.inputs[0]).toMatchObject({ key: "weight", now: 95, before: 80 });
    expect(await getSignalLevels(early)).toEqual({ bp: summary(pages.bp), ir: summary(pages.ir) });
  });
});
