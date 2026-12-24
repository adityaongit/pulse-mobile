// The coach's tools over the 180-day demo seed on the in-memory Store, as Pulse's src/server/coach/tools.test.ts runs
// them over its seeded database: each tool returns this person's own numbers (the store bound to the ctx), with
// reasons for gaps, and nothing from another store.
import { beforeAll, describe, expect, it } from "vitest";
import { MemoryStore } from "@/data/memory";
import { seedDemo } from "@/data/seed";
import type { LoggedEntryRow, ScoreRow } from "@/data/store";
import type { Metrics, Profile } from "@/data/types";
import { runPipeline } from "@/pipeline";
import type { QueryCtx } from "@/queries/ctx";
import { coachInstructions } from "./instructions";
import { coachSuggestions } from "./suggestions";
import { defaultTexts } from "./texts";
import { coachTools, dayLogs, sleepDigest, trendDigest } from "./tools";

const TZ = "Asia/Kolkata";
const TODAY = "2026-10-02";
const NOW = Date.parse("2026-10-02T14:00:00+05:30") / 1000;
const PROFILE: Profile = { birthDate: "1990-01-01", sex: "male", maxHr: 183, heightCm: 178, timeZone: TZ };
const opts = { toolCallId: "t", messages: [] } as never;
/** Runs a tool's execute with the SDK's call options; the coach's tools return one value, never a stream. */
const call = async <I, O>(t: { execute?: (input: I, o: never) => O | PromiseLike<O> | AsyncIterable<O> }, input: I) => (await t.execute!(input, opts)) as O;

async function ctxFor(store: MemoryStore): Promise<QueryCtx> {
  return { store, profile: PROFILE, timeZone: TZ, today: TODAY, now: NOW, sync: await store.getSyncState() };
}

/** The tools over a store with no rows: another person's empty phone. */
const blank = async () => coachTools(await ctxFor(new MemoryStore()));

const emptyRow = (day: string): ScoreRow => ({
  day,
  scoringVersion: 1,
  strain: null,
  activities: null,
  sessionRhrBpm: null,
  recovery: null,
  sleep: null,
  training_load: null,
  strain_target: null,
  sleep_planner: null,
  energy_bank: null,
  stress: null,
  health_monitor: null,
  healthspan: null,
  fitness: null,
  journal_impact: null,
});

const metricsRow = (day: string, hrvMs: number) => ({ day, hrvMs }) as unknown as Metrics;

let store: MemoryStore;
let ctx: QueryCtx;
beforeAll(async () => {
  store = new MemoryStore();
  await seedDemo(store, { today: TODAY, timeZone: TZ, now: NOW });
  await runPipeline(store, PROFILE, { today: TODAY });
  ctx = await ctxFor(store);
});

describe("coach tools", () => {
  it("trend ranges preserve daily gaps, units and equal-length previous periods", async () => {
    const empty = new MemoryStore();
    await empty.putScores({ ...emptyRow("2026-09-28"), recovery: { value: 40, reason: null, provisional: false } as never });
    await empty.putScores({ ...emptyRow("2026-10-01"), recovery: { value: 80, reason: null, provisional: true } as never });
    const r = await trendDigest(await ctxFor(empty), "recovery", "2026-09-30", "2026-10-02");
    expect(r.points.map((p) => p.value)).toEqual([null, 80, null]);
    expect(r.points[1].provisional).toBe(true);
    expect(r).toMatchObject({ unit: "%", observedDays: 1, calendarDays: 3, average: { value: 80 }, previous: { start: "2026-09-27", end: "2026-09-29", observedDays: 1, average: { value: 40 } } });
    expect((await trendDigest(ctx, "hours")).unit).toBe("min");
  });

  it("trend windows cap size, clamp future dates and exclude accumulating partial-day metrics", async () => {
    const r = await trendDigest(ctx, "strain", "2020-01-01", "2030-01-01");
    expect(r.calendarDays).toBe(90);
    expect(r.end).toBe(TODAY);
    expect(r.points.at(-1)).toMatchObject({ day: TODAY, value: null, excludedPartialDay: true });
    expect((await trendDigest(ctx, "recovery", "2030-01-01")).calendarDays).toBe(1);
  });

  it("sleep exposes measured detail and a separate, dated bedtime plan", async () => {
    const s = await sleepDigest(ctx, TODAY);
    expect(s.summary.map((v) => v.key)).toContain("efficiency");
    expect(s.summary.map((v) => v.key)).toContain("consistency");
    expect(s.details.map((v) => v.key)).toContain("debt");
    expect(s.planner.value?.plans).toHaveLength(3);
    expect(s.timeZone).toBe(TZ);
    expect(s.asleepMinutes.value).toBeGreaterThan(0);
  });

  it("get_day reads this person's stored scores, with a guidance line and only Pulse's scales", async () => {
    const day = await call(coachTools(ctx).get_day, { day: "2026-09-30" });
    const stored = await store.getScores("2026-09-30");
    expect(day.day).toBe("2026-09-30");
    expect(day.isToday).toBe(false);
    expect(day.recovery.value).toBe(Math.round(stored!.recovery!.value!));
    expect(day.recovery.contributors.length).toBeGreaterThan(0);
    expect(day.strain.scale).toBe("percent, 0-100 (above 100 on a very big day)");
    expect(typeof day.guidance).toBe("object");
    // A future day resolves to today; a day before the data starts resolves to the first day.
    expect((await call(coachTools(ctx).get_day, { day: "2030-01-01" })).day).toBe(TODAY);
    expect((await call(coachTools(ctx).get_sleep, { day: "2001-01-01" })).day).toBe(ctx.sync.firstDay);
  });

  it("get_day on a store with no data gives reasons, never zeros", async () => {
    const day = await call((await blank()).get_day, {});
    expect(day.recovery).toMatchObject({ value: null });
    expect(day.recovery.reason).toEqual(expect.any(String));
    expect(day.sleep.hoursAsleep).toBeNull();
  });

  it("workout detail is reachable from the list but cannot be read from another person's store", async () => {
    const tools = coachTools(ctx);
    const list = await call(tools.get_activities, { days: 14 });
    expect(list.workouts.length).toBeGreaterThan(0);
    expect(list.end).toBe(TODAY);
    const detail = await call(tools.get_activity, { id: list.workouts[0].id });
    expect(detail.workout!.stats.length).toBeGreaterThan(0);
    expect(detail.workout!.zones).toHaveProperty("reason");
    const other = await blank();
    expect(await call(other.get_activity, { id: list.workouts[0].id })).toMatchObject({ workout: null, reason: "no_data" });
    expect((await call(other.get_activities, { days: 14 })).workouts).toEqual([]);
  });

  it("a historical health result is unaffected by later fitness and healthspan values", async () => {
    const history = new MemoryStore();
    await seedDemo(history, { today: TODAY, timeZone: TZ, now: NOW });
    await runPipeline(history, PROFILE, { today: TODAY });
    const tools = coachTools(await ctxFor(history));
    const before = await call(tools.get_health, { day: "2026-09-15" });
    expect(before.vitals.length).toBeGreaterThan(0);
    const last = (await history.getScores(TODAY))!;
    await history.putScores({ ...last, fitness: { ...(last.fitness as object), reason: null, vo2max: 99 } as never, healthspan: { ...(last.healthspan as object), reason: null, pulseAge: 99 } as never });
    expect(await call(tools.get_health, { day: "2026-09-15" })).toEqual(before);
  });

  it("habit results retain sample sizes, uncertainty and insufficient-data counts", async () => {
    const result = await call(coachTools(ctx).get_journal_impacts, { outcome: "hrv" });
    expect(result.unit).toBe("SD");
    expect(result.effects.length + result.needsMoreData.length).toBeGreaterThan(0);
    for (const effect of result.effects) expect(effect).toMatchObject({ yesDays: expect.any(Number), noDays: expect.any(Number), confidenceInterval: expect.any(Array), effect: expect.any(String) });
    for (const item of result.needsMoreData) expect(item).toMatchObject({ yesDays: expect.any(Number), noDays: expect.any(Number) });
    expect((await call((await blank()).get_journal_impacts, { outcome: "recovery" })).effects).toEqual([]);
  });

  it("the latest weekly report is read from this person's reports, none on an empty store", async () => {
    const week = await call(coachTools(ctx).get_report, { kind: "week" });
    expect(week).toMatchObject({ period: expect.stringMatching(/^\d{4}-W\d{2}$/), partial: false });
    expect(await call((await blank()).get_report, { kind: "month" })).toEqual({ report: null, reason: "no_data" });
  });

  it("the profile tool gives age, sex, max HR and data start, nothing identifying", async () => {
    const p = await call(coachTools(ctx).get_profile, {});
    expect(p).toEqual({ age: 36, sex: "male", maxHr: 183, timeZone: TZ, firstDayWithData: ctx.sync.firstDay, today: TODAY, weekAgo: "2026-09-25" });
  });

  it("suggestion baselines exclude today's HRV", async () => {
    const empty = new MemoryStore();
    await empty.upsertMetrics([metricsRow("2026-10-01", 60), metricsRow("2026-10-02", 50)]);
    const s = await coachSuggestions(await ctxFor(empty));
    expect(s.map((x) => x.key)).toContain("hrv");
    expect(s[0]).toEqual({ key: "brief", text: "Today's brief" });
    expect(s.length).toBeLessThanOrEqual(4);
  });
});

/** Food logged in Pulse: the coach's tools must read it, the way the Nutrition screen counts it. */
describe("coach nutrition", () => {
  const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+05:30`) / 1000;
  const food = (id: string, day: string, hhmm: string, kcal: number, protein: number | null, carbs: number | null, fat: number | null): LoggedEntryRow => ({
    id,
    type: "nutrition-log",
    ts: at(day, hhmm),
    day,
    data: { name: id, meal: "BREAKFAST", kcal, protein, carbs, fat },
    createdAt: at(day, hhmm),
    source: "pulse",
  });

  /** Today's food typed into Pulse, with no Health Connect roll-up behind it. */
  const foodOnly = async () => {
    const s = new MemoryStore();
    await s.addLoggedEntries([food("oats", TODAY, "08:00", 500, 20, 70, 12), food("eggs", TODAY, "12:30", 300, 24, 2, 20)]);
    return ctxFor(s);
  };

  it("get_day carries the day's calories and macros, so a question about food has numbers", async () => {
    const day = await call(coachTools(await foodOnly()).get_day, {});
    expect(day.day).toBe(TODAY);
    expect(day.nutrition).toMatchObject({
      kcal: { value: 800, reason: null, provisional: true },
      protein: { value: 44, reason: null, provisional: true },
      carbs: { value: 72, reason: null },
      fat: { value: 32, reason: null },
    });
  });

  it("get_day reads the day asked for, not today's food", async () => {
    const s = new MemoryStore();
    await s.addLoggedEntries([food("oats", TODAY, "08:00", 500, 20, 70, 12), food("rice", "2026-09-30", "13:00", 700, 30, 90, 15)]);
    const day = await call(coachTools(await ctxFor(s)).get_day, { day: "2026-09-30" });
    expect(day.nutrition).toMatchObject({ kcal: { value: 700, provisional: false }, protein: { value: 30 } });
  });

  it("get_day says no_data when nothing is logged, never zero", async () => {
    const empty = await call((await blank()).get_day, {});
    expect(empty.nutrition).toMatchObject({ kcal: { value: null, reason: "no_data" }, protein: { value: null, reason: "no_data" } });
  });

  it("counts a meal logged in both apps once, as the Nutrition screen does", async () => {
    const s = new MemoryStore();
    await s.addLoggedEntries([food("eggs", TODAY, "08:00", 300, 24, 2, 20)]);
    await s.upsertDailyValues([
      { day: TODAY, key: "calories_in", value: 300 },
      { day: TODAY, key: "protein", value: 24 },
    ]);
    await s.replaceExternalEntries({ from: TODAY, to: TODAY }, [{ ...food("fitbit-eggs", TODAY, "08:05", 300, 24, 2, 20), source: "health_connect" }]);
    const day = await call(coachTools(await ctxFor(s)).get_day, {});
    expect(day.nutrition).toMatchObject({ kcal: { value: 300 }, protein: { value: 24 } });
  });

  it("get_trend compares food across completed days and leaves today's running total out of the average", async () => {
    const s = new MemoryStore();
    await s.addLoggedEntries([food("oats", TODAY, "08:00", 500, 20, 70, 12), food("rice", "2026-10-01", "13:00", 700, 30, 90, 15)]);
    const r = await trendDigest(await ctxFor(s), "protein", "2026-10-01", TODAY);
    expect(r.points.map((p) => p.value)).toEqual([30, null]);
    expect(r.points.at(-1)).toMatchObject({ day: TODAY, excludedPartialDay: true });
    expect(r.average.value).toBe(30);
  });

  it("food is bound to the person's own store", async () => {
    expect(await call((await blank()).get_trend, { metric: "protein", start: TODAY, end: TODAY })).toMatchObject({ points: [{ value: null }], observedDays: 0 });
  });

  it("the instructions and tool descriptions name nutrition, so the model knows where to look", () => {
    expect(defaultTexts("instructions")).toMatch(/nutrition|food|calorie/i);
    expect(defaultTexts("tool.get_day")).toMatch(/nutrition|food|calorie/i);
    expect(defaultTexts("tool.get_trend.metric")).toMatch(/protein|calories_in/);
    expect(coachInstructions(ctx)).toMatch(/nutrition|food|calorie/i);
  });
});

describe("the day's logs (#151)", () => {
  it("gives moods and symptoms, and the period covering the day only on a female profile", async () => {
    const store = new MemoryStore();
    const row = (id: string, type: string, day: string, data: unknown): LoggedEntryRow => ({ id, type, ts: Date.parse(`${day}T09:00:00+05:30`) / 1000, day, data, createdAt: 0, source: "pulse" });
    await store.addLoggedEntries([
      row("m", "moods", TODAY, { moods: ["CALM", "FATIGUED"], valence: "PLEASANT" }),
      row("s", "symptoms", TODAY, { symptoms: ["HEADACHE"] }),
      row("p", "menstrual-period", "2026-09-29", { start: "2026-09-29", end: "2026-10-03", flow: "MEDIUM" }),
      row("old", "moods", "2026-10-01", { moods: ["SAD"], valence: "UNPLEASANT" }),
    ]);
    const male = await dayLogs(await ctxFor(store), TODAY);
    expect(male).toEqual({ moods: [{ valence: "PLEASANT", moods: ["CALM", "FATIGUED"] }], symptoms: ["HEADACHE"] });
    const female = await dayLogs({ ...(await ctxFor(store)), profile: { ...PROFILE, sex: "female" } }, TODAY);
    expect(female.period).toEqual({ flow: "MEDIUM", start: "2026-09-29", end: "2026-10-03" });
    expect(female.ovulationTests).toEqual([]);
  });
});
