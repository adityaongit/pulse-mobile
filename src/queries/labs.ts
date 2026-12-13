// Blood work (Health › Blood work): the panels typed in or read from a lab report, each marker against the report's
// own range (else a guideline's), and one marker's history across panels. Pulse-only (no halo counterpart): panels are
// `lab-panel` logged entries (src/queries/log.ts), kept on the phone.
import type { LoggedEntryRow, Store } from "@/data/store";
import { flagOf, markerLabel, markerOf, MARKER_GROUPS, refFor, toMarkerUnit, type Flag, type MarkerGroup, type RefLimit } from "@/lib/labs";
import type { QueryCtx } from "./ctx";
import { LAB_VIAS, type LabMarker, type LabPanelData, type LabVia } from "./log";

export type LabPanel = { id: string; day: string; ts: number; data: LabPanelData; source: LoggedEntryRow["source"] };

/** A stored panel's data, read defensively: a marker without a finite value or a unit is dropped. */
export function panelOf(e: LoggedEntryRow): LabPanel | null {
  const d = e.data as Partial<LabPanelData> | null;
  if (!d || !Array.isArray(d.markers)) return null;
  const markers = d.markers.filter((m): m is LabMarker => !!m && Number.isFinite(m.value) && typeof m.unit === "string");
  const via: LabVia = LAB_VIAS.includes(d.via as LabVia) ? (d.via as LabVia) : "manual";
  return { id: e.id, day: e.day, ts: e.ts, source: e.source, data: { lab: d.lab ?? null, fasting: d.fasting ?? null, via, markers, note: d.note } };
}

/** Every panel, newest first. */
export async function readPanels(store: Store): Promise<LabPanel[]> {
  return (await store.loggedEntriesOf(["lab-panel"])).map(panelOf).filter((p): p is LabPanel => p !== null);
}

/** A panel's known markers in catalogue units, by key; a marker in a unit Pulse can't convert is left out. */
export function panelValues(p: LabPanel): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of p.data.markers) {
    const def = markerOf(m.key);
    const v = def ? toMarkerUnit(def, m.value, m.unit) : null;
    if (def && v != null) out[def.key] = v;
  }
  return out;
}

export type MarkerRow = {
  key: string | null;
  label: string;
  /** As printed. */
  value: number;
  unit: string;
  cmp: "<" | ">" | null;
  /** In the catalogue's unit (null for a marker it doesn't know, or a unit it can't convert). */
  value2: number | null;
  unit2: string | null;
  flag: Flag;
  /** The range the flag used: the report's (in its unit), else the guideline's (in the catalogue's unit). */
  range: { low: number | null; high: number | null; unit: string; src: string } | null;
};

function rowOf(m: LabMarker, sex: string): MarkerRow {
  const def = markerOf(m.key);
  const value2 = def ? toMarkerUnit(def, m.value, m.unit) : null;
  const printed = m.refLow != null || m.refHigh != null ? { low: m.refLow ?? null, high: m.refHigh ?? null } : null;
  const ref: RefLimit | null = def ? refFor(def, sex) : null;
  // The report's range is in the printed unit; the guideline's in the catalogue's.
  const flag = printed ? flagOf(m.value, printed, null) : value2 != null && def ? flagOf(value2, null, ref, def.decimals) : null;
  const range = printed
    ? { ...printed, unit: m.unit, src: "report" }
    : ref && def && value2 != null
      ? { low: ref.low ?? null, high: ref.high ?? null, unit: def.unit, src: ref.src }
      : null;
  return { key: def ? def.key : null, label: markerLabel(def?.key ?? null, m.name ?? m.key ?? ""), value: m.value, unit: m.unit, cmp: m.cmp ?? null, value2, unit2: def?.unit ?? null, flag, range };
}

export type LabPanelRow = { id: string; day: string; lab: string | null; fasting: boolean | null; via: LabVia; count: number; flagged: number; readOnly: boolean };
export type LabsVM = { panels: LabPanelRow[]; today: string };

const rowsOf = (p: LabPanel, sex: string) => p.data.markers.map((m) => rowOf(m, sex));
const summaryOf = (p: LabPanel, sex: string): LabPanelRow => ({
  id: p.id,
  day: p.day,
  lab: p.data.lab,
  fasting: p.data.fasting,
  via: p.data.via,
  count: p.data.markers.length,
  flagged: rowsOf(p, sex).filter((r) => r.flag).length,
  readOnly: p.source !== "pulse",
});

export async function getLabs(ctx: QueryCtx): Promise<LabsVM> {
  const panels = await readPanels(ctx.store);
  return { panels: panels.map((p) => summaryOf(p, ctx.profile.sex)), today: ctx.today };
}

export type LabPanelVM = LabPanelRow & { note: string | null; groups: { group: MarkerGroup | "other"; markers: MarkerRow[] }[] };

/** One panel, its markers grouped as the catalogue groups them (unknown ones last); null when there is no such panel. */
export async function getLabPanel(ctx: QueryCtx, id: string): Promise<LabPanelVM | null> {
  const p = (await readPanels(ctx.store)).find((x) => x.id === id);
  if (!p) return null;
  const rows = rowsOf(p, ctx.profile.sex);
  const groupOf = (r: MarkerRow): MarkerGroup | "other" => markerOf(r.key)?.group ?? "other";
  const order = [...MARKER_GROUPS, "other"] as const;
  const groups = order.map((group) => ({ group, markers: rows.filter((r) => groupOf(r) === group) })).filter((g) => g.markers.length);
  return { ...summaryOf(p, ctx.profile.sex), note: p.data.note ?? null, groups };
}

export type MarkerPoint = { day: string; value: number; panelId: string; flag: Flag };
export type MarkerVM = { key: string; label: string; unit: string; group: MarkerGroup; points: MarkerPoint[]; latest: MarkerPoint | null; ref: RefLimit | null };

/** One catalogue marker across every panel, oldest first, in the catalogue's unit; null for a key it doesn't know. */
export async function getMarker(ctx: QueryCtx, key: string): Promise<MarkerVM | null> {
  const def = markerOf(key);
  if (!def) return null;
  const panels = await readPanels(ctx.store);
  const points: MarkerPoint[] = [];
  for (const p of [...panels].reverse()) {
    const m = p.data.markers.find((x) => x.key === def.key);
    const r = m ? rowOf(m, ctx.profile.sex) : null;
    if (r?.value2 != null) points.push({ day: p.day, value: r.value2, panelId: p.id, flag: r.flag });
  }
  return { key: def.key, label: markerLabel(def.key), unit: def.unit, group: def.group, points, latest: points.at(-1) ?? null, ref: refFor(def, ctx.profile.sex) };
}
