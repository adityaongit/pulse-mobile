// Blood work on the in-memory store: the actions that save panels and monthly trends, and the queries that read them
// back (src/queries/labs.ts, src/queries/metabolic.ts).
import { beforeEach, describe, expect, it } from "vitest";
import { deleteLabPanel, deleteTrend, saveLabPanel, saveTrend, type PanelInput } from "@/actions/labs";
import type { ActionCtx } from "@/actions/journal";
import { bmiOf, metsIr, tyg } from "@/core/algorithms/metabolic";
import { phenoAge, PHENOAGE_MARKERS } from "@/core/algorithms/phenoAge";
import { openMemoryStore } from "@/data/memory";
import type { Store } from "@/data/store";
import { emptyMetrics, type Profile } from "@/data/types";
import { fractionalYears } from "@/lib/time";
import type { QueryCtx } from "./ctx";
import { getLabPanel, getLabs, getMarker } from "./labs";
import { compareMonths, getMetabolic, getTrends, monthStep, PHENO_WINDOW_DAYS, type MonthRow } from "./metabolic";

const TZ = "Asia/Bangkok";
// 2026-12-13 10:00 in Bangkok.
const NOW = Date.parse("2026-12-13T03:00:00Z") / 1000;
const TODAY = "2026-12-13";

let store: Store;
let profile: Profile;
const c = (): ActionCtx => ({ store, profile, timeZone: TZ, nowS: () => NOW });
const q = (): QueryCtx => ({ store, profile, timeZone: TZ, today: TODAY, now: NOW, sync: { lastSyncTs: null, firstDay: null, lastError: null } });

const panel = (day: string, markers: PanelInput["markers"], extra: Partial<PanelInput> = {}): PanelInput => ({ day, lab: null, fasting: null, via: "manual", markers, ...extra });
async function save(input: PanelInput, id?: string) {
  const r = await saveLabPanel(c(), input, id);
  if (!r.ok) throw new Error(r.error);
  return r.data.id;
}

beforeEach(() => {
  store = openMemoryStore();
  profile = { birthDate: "1980-06-15", sex: "male", maxHr: null, heightCm: 175, timeZone: TZ };
});

describe("saveLabPanel", () => {
  it("keeps a panel on its drawn day at local noon, as a Pulse entry", async () => {
    const id = await save(panel("2026-11-02", [{ key: "glucose", value: 92, unit: "mg/dL" }], { lab: "City Lab", fasting: true }));
    const [row] = await store.loggedEntriesOf(["lab-panel"]);
    expect(row).toMatchObject({ id, type: "lab-panel", day: "2026-11-02", source: "pulse", ts: Date.parse("2026-11-02T05:00:00Z") / 1000 });
    expect(row.data).toEqual({ lab: "City Lab", fasting: true, via: "manual", markers: [{ key: "glucose", value: 92, unit: "mg/dL" }] });
  });

  it("refuses what the form must fix", async () => {
    const g = { key: "glucose", value: 92, unit: "mg/dL" };
    expect(await saveLabPanel(c(), panel("2026-12-14", [g]))).toEqual({ ok: false, error: "The date can't be after today." });
    expect(await saveLabPanel(c(), panel("2026-12-01", []))).toEqual({ ok: false, error: "Each result needs a number from 0 up." });
    expect(await saveLabPanel(c(), panel("2026-12-01", [{ ...g, value: -1 }]))).toMatchObject({ ok: false, error: "Each result needs a number from 0 up." });
    expect(await saveLabPanel(c(), panel("2026-12-01", [{ key: null, value: 3, unit: "mg/L" }]))).toMatchObject({ ok: false, error: "Give each other result a name." });
    expect(await saveLabPanel(c(), panel("2026-12-01", [{ ...g, unit: " " }]))).toMatchObject({ ok: false, error: "Give each result its unit." });
    expect(await saveLabPanel(c(), panel("2026-12-01", [{ ...g, refLow: 99, refHigh: 70 }]))).toMatchObject({ ok: false, error: "A range's low end must be below its high end." });
    expect(await saveLabPanel(c(), panel("2026-02-30", [g]))).toMatchObject({ ok: false, error: "Check the panel's fields." });
    expect(await store.loggedEntriesOf(["lab-panel"])).toEqual([]);
  });

  it("edits and deletes only its own panels", async () => {
    const id = await save(panel("2026-11-02", [{ key: "glucose", value: 92, unit: "mg/dL" }]));
    await save(panel("2026-11-03", [{ key: "glucose", value: 95, unit: "mg/dL" }]), id);
    expect((await store.loggedEntriesOf(["lab-panel"])).map((e) => [e.id, e.day])).toEqual([[id, "2026-11-03"]]);
    await store.addLoggedEntries([{ id: "hc-1", type: "lab-panel", ts: NOW - 86400, day: "2026-12-12", data: { lab: null, fasting: null, via: "manual", markers: [] }, createdAt: NOW, source: "health_connect" }]);
    expect(await saveLabPanel(c(), panel("2026-12-12", [{ key: "glucose", value: 1, unit: "mg/dL" }]), "hc-1")).toEqual({ ok: false, error: "This panel is no longer here." });
    expect(await saveLabPanel(c(), panel("2026-12-12", [{ key: "glucose", value: 1, unit: "mg/dL" }]), "gone")).toEqual({ ok: false, error: "This panel is no longer here." });
    expect(await deleteLabPanel(c(), "hc-1")).toMatchObject({ ok: false });
    expect(await deleteLabPanel(c(), id)).toEqual({ ok: true, data: undefined });
    expect(await deleteLabPanel(c(), id)).toEqual({ ok: true, data: undefined });
    expect((await store.loggedEntriesOf(["lab-panel"])).map((e) => e.id)).toEqual(["hc-1"]);
  });
});

describe("blood work queries", () => {
  it("lists panels newest first and flags each result against the report's range, else a guideline's", async () => {
    const older = await save(panel("2026-09-10", [{ key: "glucose", value: 5.5, unit: "mmol/L" }]));
    const newer = await save(
      panel(
        "2026-11-20",
        [
          // Printed range wins: 105 is inside this lab's 70-110 though over the ADA's 99.
          { key: "glucose", value: 105, unit: "mg/dL", refLow: 70, refHigh: 110 },
          // No printed range: the ATP III limit (150+ high).
          { key: "triglycerides", value: 2.0, unit: "mmol/L" },
          // HDL's limit is by sex: 45 is fine for a man.
          { key: "hdl", value: 45, unit: "mg/dL" },
          // A unit the catalogue can't convert: kept as printed, not flagged, not charted.
          { key: "crp", value: 3, unit: "nmol/L" },
          { key: null, name: "Homocysteine", value: 12, unit: "µmol/L", refHigh: 10 },
        ],
        { lab: "City Lab", fasting: true },
      ),
    );
    const vm = await getLabs(q());
    expect(vm.panels.map((p) => [p.id, p.count, p.flagged, p.readOnly])).toEqual([
      [newer, 5, 2, false],
      [older, 1, 0, false],
    ]);

    const p = await getLabPanel(q(), newer);
    expect(p?.groups.map((g) => g.group)).toEqual(["metabolic", "lipids", "inflammation", "other"]);
    const rows = Object.fromEntries(p!.groups.flatMap((g) => g.markers).map((r) => [r.label, r]));
    expect(rows.Glucose).toMatchObject({ flag: null, range: { low: 70, high: 110, unit: "mg/dL", src: "report" } });
    expect(rows.Triglycerides).toMatchObject({ flag: "high", unit2: "mg/dL", range: { low: null, high: 149, src: "atp3" } });
    expect(rows.Triglycerides.value2).toBeCloseTo(177.14, 2);
    expect(rows["HDL cholesterol"]).toMatchObject({ flag: null, range: { low: 40, src: "atp3" } });
    expect(rows["C-reactive protein"]).toMatchObject({ value: 3, value2: null, flag: null, range: null });
    expect(rows.Homocysteine).toMatchObject({ key: null, flag: "high", range: { low: null, high: 10, unit: "µmol/L", src: "report" } });
    expect(await getLabPanel(q(), "nope")).toBeNull();

    profile = { ...profile, sex: "female" };
    const f = await getLabPanel(q(), newer);
    expect(f!.groups.flatMap((g) => g.markers).find((r) => r.key === "hdl")).toMatchObject({ flag: "low", range: { low: 50 } });
  });

  it("charts one marker across panels in the catalogue's unit, oldest first", async () => {
    const a = await save(panel("2026-09-10", [{ key: "glucose", value: 5.5, unit: "mmol/L" }]));
    await save(panel("2026-10-10", [{ key: "glucose", value: 1, unit: "furlongs" }]));
    const b = await save(panel("2026-11-20", [{ key: "glucose", value: 104, unit: "mg/dL" }]));
    const m = await getMarker(q(), "glucose");
    expect(m?.points.map((x) => [x.panelId, x.day, Math.round(x.value * 100) / 100, x.flag])).toEqual([
      // 99.09 mg/dL shows as 99: inside the ADA's limit, as 5.5 mmol/L is.
      [a, "2026-09-10", 99.09, null],
      [b, "2026-11-20", 104, "high"],
    ]);
    expect(m?.latest?.panelId).toBe(b);
    expect(m?.ref).toEqual({ low: 70, high: 99, src: "ada" });
    expect(await getMarker(q(), "unobtainium")).toBeNull();
    expect((await getMarker(q(), "hba1c"))?.points).toEqual([]);
  });
});

describe("monthly trends", () => {
  it("keeps one entry per kind and month, newest first, and refuses a month not yet over", async () => {
    expect(await saveTrend(c(), "ir", { month: "2026-10", level: "typical" })).toEqual({ ok: true, data: undefined });
    expect(await saveTrend(c(), "ir", { month: "2026-11", level: "higher", text: "  Higher than your typical range " })).toMatchObject({ ok: true });
    expect(await saveTrend(c(), "ir", { month: "2026-10", level: "higher" })).toMatchObject({ ok: true });
    expect(await saveTrend(c(), "bp", { month: "2026-11", level: "not_enough_data" })).toMatchObject({ ok: true });
    expect(await saveTrend(c(), "bp", { month: "2026-12", level: "typical" })).toEqual({ ok: false, error: "Pick a month that has ended." });
    expect(await saveTrend(c(), "bp", { month: "2026-13", level: "typical" })).toMatchObject({ ok: false });
    expect(await saveTrend(c(), "bp", { month: "2026-10", level: "odd" as never })).toMatchObject({ ok: false });

    const { trends } = await getTrends(q());
    expect(trends.ir.map((t) => [t.month, t.level, t.text])).toEqual([
      ["2026-11", "higher", "Higher than your typical range"],
      ["2026-10", "higher", null],
    ]);
    expect(trends.bp.map((t) => [t.month, t.level])).toEqual([["2026-11", "not_enough_data"]]);
    await deleteTrend(c(), "ir", "2026-10");
    expect((await getTrends(q())).trends.ir.map((t) => t.month)).toEqual(["2026-11"]);
  });

  it("steps months across years", () => {
    expect(monthStep("2026-01", -1)).toBe("2025-12");
    expect(monthStep("2026-12", 1)).toBe("2027-01");
    expect(monthStep("2026-03", -14)).toBe("2025-01");
  });

  it("compares higher months against typical ones only with three of each", () => {
    const month = (i: number, ir: MonthRow["ir"], steps: number): MonthRow => ({ month: monthStep("2026-12", -i), steps, sleepH: 7, rhr: null, hrv: null, vo2: null, weight: null, strain: null, alcoholDays: i % 2, days: 30, ir, bp: null });
    const months = [month(1, "higher", 4000), month(2, "higher", 5000), month(3, "typical", 9000), month(4, "typical", 10000), month(5, "typical", 11000), month(6, "not_enough_data", 1)];
    expect(compareMonths("ir", months)).toEqual({ kind: "ir", higher: 2, typical: 3, rows: null });
    const full = compareMonths("ir", [...months, month(7, "higher", 6000)]);
    expect(full.rows?.find((r) => r.field === "steps")).toEqual({ field: "steps", higher: 5000, typical: 10000 });
    expect(full.rows?.find((r) => r.field === "rhr")).toEqual({ field: "rhr", higher: null, typical: null });
    // A month with no wearable days doesn't count.
    expect(compareMonths("ir", [...months, { ...month(7, "higher", 6000), days: 0 }]).rows).toBeNull();
  });
});

describe("getMetabolic", () => {
  // The nine Phenotypic Age markers as a US report prints them.
  const PHENO: PanelInput["markers"] = [
    { key: "albumin", value: 4.2, unit: "g/dL" },
    { key: "creatinine", value: 0.9, unit: "mg/dL" },
    { key: "glucose", value: 95, unit: "mg/dL" },
    { key: "crp", value: 1.2, unit: "mg/L" },
    { key: "lymphocyte_pct", value: 30, unit: "%" },
    { key: "mcv", value: 90, unit: "fL" },
    { key: "rdw", value: 13, unit: "%" },
    { key: "alp", value: 70, unit: "U/L" },
    { key: "wbc", value: 6, unit: "10^3/µL" },
  ];
  const expectedPheno = (day: string) =>
    phenoAge({ albuminGL: 42, creatinineUmolL: 0.9 * 88.4, glucoseMmolL: 95 / 18.016, crpMgDl: 0.12, lymphocytePct: 30, mcvFl: 90, rdwPct: 13, alpUL: 70, wbcK: 6, age: fractionalYears("1980-06-15", day) });

  it("says what is missing on an empty store", async () => {
    const vm = await getMetabolic(q());
    expect(vm.indices).toBeNull();
    expect(vm.pheno).toMatchObject({ value: null, reason: "no_data", missing: [...PHENOAGE_MARKERS] });
    expect(vm.trends).toEqual({ ir: [], bp: [] });
    expect(vm.months).toHaveLength(12);
    expect(vm.months[0].month).toBe("2026-12");
    expect(vm.months[11].month).toBe("2026-01");
    expect(vm.compare.ir).toMatchObject({ higher: 0, typical: 0, rows: null });
  });

  it("reads the indices from the newest fasting panel, with BMI from a weight near the draw", async () => {
    await store.upsertMetrics([{ ...emptyMetrics("2026-10-25"), weightKg: 98 }]);
    const fasting = await save(panel("2026-11-02", [
      { key: "glucose", value: 100, unit: "mg/dL" },
      { key: "triglycerides", value: 150, unit: "mg/dL" },
      { key: "hdl", value: 50, unit: "mg/dL" },
      { key: "insulin", value: 60, unit: "pmol/L" },
    ], { fasting: true }));
    // Newer, but not fasting: it gives no index.
    await save(panel("2026-12-01", [{ key: "glucose", value: 130, unit: "mg/dL" }, { key: "triglycerides", value: 300, unit: "mg/dL" }], { fasting: false }));

    const vm = await getMetabolic(q());
    expect(vm.indices?.panelId).toBe(fasting);
    const r = Object.fromEntries(vm.indices!.results.map((x) => [x.key, x]));
    expect(r.tyg.value).toBeCloseTo(tyg(150, 100), 10);
    expect(r.tgHdl.value).toBeCloseTo(3, 10);
    expect(r.homaIr.value).toBeCloseTo((10 * (100 / 18.016)) / 22.5, 10);
    expect(r.metsIr.value).toBeCloseTo(metsIr(100, 150, bmiOf(98, 175), 50), 10);
    expect(vm.history.tyg).toEqual([{ day: "2026-11-02", value: r.tyg.value }]);
  });

  it("asks for height or a weight near the draw before METS-IR", async () => {
    await store.upsertMetrics([{ ...emptyMetrics("2026-09-01"), weightKg: 98 }]);
    await save(panel("2026-11-02", [{ key: "glucose", value: 100, unit: "mg/dL" }, { key: "triglycerides", value: 150, unit: "mg/dL" }, { key: "hdl", value: 50, unit: "mg/dL" }], { fasting: true }));
    const vm = await getMetabolic(q());
    expect(vm.indices?.results.find((x) => x.key === "metsIr")).toMatchObject({ value: null, need: "bmi" });
    expect(vm.indices?.results.find((x) => x.key === "homaIr")).toMatchObject({ value: null, missing: ["insulin"] });
  });

  it("shows the newest panel's gaps when no panel gives an index", async () => {
    const id = await save(panel("2026-11-02", [{ key: "glucose", value: 100, unit: "mg/dL" }, { key: "triglycerides", value: 150, unit: "mg/dL" }]));
    const vm = await getMetabolic(q());
    expect(vm.indices?.panelId).toBe(id);
    expect(vm.indices?.results.find((x) => x.key === "tyg")).toMatchObject({ value: null, need: "fasting" });
  });

  it("computes Phenotypic Age from one panel, or from panels drawn within 90 days of each other", async () => {
    await save(panel("2026-11-02", PHENO));
    let vm = await getMetabolic(q());
    expect(vm.pheno.value?.value).toBeCloseTo(expectedPheno("2026-11-02"), 8);
    expect(vm.pheno.value).toMatchObject({ day: "2026-11-02", panels: 1 });
    expect(vm.pheno.value?.delta).toBeCloseTo(vm.pheno.value!.value - fractionalYears("1980-06-15", "2026-11-02"), 10);

    store = openMemoryStore();
    await save(panel("2026-08-20", PHENO.filter((m) => m.key === "crp")));
    await save(panel("2026-11-02", PHENO.filter((m) => m.key !== "crp")));
    vm = await getMetabolic(q());
    expect(vm.pheno.value).toMatchObject({ day: "2026-11-02", panels: 2 });

    store = openMemoryStore();
    await save(panel("2026-07-01", PHENO.filter((m) => m.key === "crp")));
    await save(panel("2026-11-02", PHENO.filter((m) => m.key !== "crp")));
    vm = await getMetabolic(q());
    expect(PHENO_WINDOW_DAYS).toBe(90);
    expect(vm.pheno).toMatchObject({ value: null, missing: ["crp"] });
  });

  it("lays each month's trend beside the wearable's averages", async () => {
    await store.upsertMetrics([
      { ...emptyMetrics("2026-11-03"), steps: 8000, rhrBpm: 58 },
      { ...emptyMetrics("2026-11-04"), steps: 6000, rhrBpm: 60 },
    ]);
    await store.setJournal({ day: "2026-11-04", tag: "alcohol", value: 1 });
    await saveTrend(c(), "ir", { month: "2026-11", level: "higher" });
    const vm = await getMetabolic(q());
    const nov = vm.months.find((m) => m.month === "2026-11");
    expect(nov).toMatchObject({ steps: 7000, rhr: 59, alcoholDays: 1, ir: "higher", bp: null, days: 2 });
    expect(vm.months.find((m) => m.month === "2026-10")).toMatchObject({ steps: null, days: 0, ir: null });
  });
});
