// Blood work and the monthly trends: saved as Pulse's own logged entries (`lab-panel`, `bp-trend`, `ir-trend`), on the
// phone only. Results are returned rather than thrown so a form can show them; the caller reloads the screens
// (`dataChanged`) after a write. Copy is in the labs namespace.
import { z } from "zod";
import { i18n } from "@/i18n/config";
import { fromWall, localDay } from "@/lib/time";
import { LAB_VIAS, newId, TREND_LEVELS, TREND_TYPE, trendId, type LabMarker, type LabPanelData, type TrendData, type TrendKind } from "@/queries/log";
import { isDay, type ActionCtx, type ActionResult } from "./journal";

const err = (key: string) => ({ ok: false as const, error: i18n.t(`labs:error.${key}` as never) as unknown as string });
const nowOf = (c: ActionCtx) => (c.nowS ? c.nowS() : Math.floor(Date.now() / 1000));

/** The most markers one panel keeps (a full workup prints about 60). */
export const MAX_MARKERS = 120;

const MarkerSchema = z.object({
  key: z.string().max(40).nullable(),
  name: z.string().trim().max(80).optional(),
  value: z.number().finite().min(0).max(1_000_000),
  unit: z.string().trim().max(24),
  cmp: z.enum(["<", ">"]).optional(),
  refLow: z.number().finite().nullable().optional(),
  refHigh: z.number().finite().nullable().optional(),
});
const PanelSchema = z.object({
  day: z.string().refine(isDay),
  lab: z.string().trim().max(80).nullable(),
  fasting: z.boolean().nullable(),
  via: z.enum(LAB_VIAS),
  markers: z.array(MarkerSchema).min(1).max(MAX_MARKERS),
  note: z.string().trim().max(500).optional(),
});
export type PanelInput = z.infer<typeof PanelSchema>;

/**
 * Saves a panel (a new one, or `id` replaced). The entry sits at noon of the drawn day, so the day stays the drawn day
 * in any time zone the phone moves to. A marker needs a name when the catalogue doesn't know it.
 */
export async function saveLabPanel(c: ActionCtx, input: PanelInput, id?: string): Promise<ActionResult<{ id: string }>> {
  const parsed = PanelSchema.safeParse(input);
  if (!parsed.success) return err(parsed.error.issues.some((i) => i.path[0] === "markers") ? "markers" : "invalid");
  const v = parsed.data;
  const now = nowOf(c);
  if (v.day > localDay(now, c.timeZone)) return err("future");
  const markers: LabMarker[] = [];
  for (const m of v.markers) {
    if (!m.key && !m.name) return err("markerName");
    if (!m.unit) return err("markerUnit");
    if (m.refLow != null && m.refHigh != null && m.refLow > m.refHigh) return err("range");
    markers.push({
      key: m.key,
      ...(m.name ? { name: m.name } : {}),
      value: m.value,
      unit: m.unit,
      ...(m.cmp ? { cmp: m.cmp } : {}),
      ...(m.refLow != null ? { refLow: m.refLow } : {}),
      ...(m.refHigh != null ? { refHigh: m.refHigh } : {}),
    });
  }
  if (id) {
    const old = (await c.store.loggedEntriesOf(["lab-panel"])).find((e) => e.id === id);
    if (!old || old.source !== "pulse") return err("notFound");
  }
  const data: LabPanelData = { lab: v.lab || null, fasting: v.fasting, via: v.via, markers, ...(v.note ? { note: v.note } : {}) };
  const ts = fromWall(`${v.day}T12:00`, c.timeZone);
  const row = { id: id ?? newId(), type: "lab-panel", ts, day: v.day, data, createdAt: now, source: "pulse" as const };
  await c.store.addLoggedEntries([row]);
  return { ok: true, data: { id: row.id } };
}

/** Deletes a panel Pulse keeps; unknown ids count as deleted. */
export async function deleteLabPanel(c: ActionCtx, id: string): Promise<ActionResult> {
  const row = (await c.store.loggedEntriesOf(["lab-panel"])).find((e) => e.id === id);
  if (row && row.source !== "pulse") return err("notFound");
  if (row) await c.store.deleteLoggedEntry(id);
  return { ok: true, data: undefined };
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const TrendSchema = z.object({ month: z.string().regex(MONTH), level: z.enum(TREND_LEVELS), text: z.string().trim().max(160).optional() });

/**
 * Saves the Google Health app's trend for one month, replacing any saved before for that month. Google publishes a
 * month's trend after it ends, so the current month or a later one is refused. The entry sits on the month's first day.
 */
export async function saveTrend(c: ActionCtx, kind: TrendKind, input: TrendData): Promise<ActionResult> {
  const parsed = TrendSchema.safeParse(input);
  if (!parsed.success) return err("invalid");
  const v = parsed.data;
  const now = nowOf(c);
  if (v.month >= localDay(now, c.timeZone).slice(0, 7)) return err("trendMonth");
  const day = `${v.month}-01`;
  const data: TrendData = { month: v.month, level: v.level, ...(v.text ? { text: v.text } : {}) };
  await c.store.addLoggedEntries([{ id: trendId(kind, v.month), type: TREND_TYPE[kind], ts: fromWall(`${day}T12:00`, c.timeZone), day, data, createdAt: now, source: "pulse" }]);
  return { ok: true, data: undefined };
}

export async function deleteTrend(c: ActionCtx, kind: TrendKind, month: string): Promise<ActionResult> {
  await c.store.deleteLoggedEntry(trendId(kind, month));
  return { ok: true, data: undefined };
}
