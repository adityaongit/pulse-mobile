// Strength Trainer writes: a workout's sets, replaced as a whole (the set logger saves the list it shows).
import { z } from "zod";
import type { StrengthSet } from "@/data/types";
import { i18n } from "@/i18n/config";
import { exerciseOf, isCustom } from "@/lib/exercises";
import { newId } from "@/queries/log";
import type { ActionCtx, ActionResult } from "./journal";

export const MAX_SETS = 200;

export const SetSchema = z.object({
  exerciseId: z.string().min(1).max(80),
  reps: z.number().int().min(1).max(1000),
  weightKg: z.number().min(0).max(1000).nullable(),
  rpe: z.number().min(1).max(10).nullable(),
  /** Unix seconds; the workout's start when not given. */
  ts: z.number().int().positive().optional(),
});
export type SetInput = z.infer<typeof SetSchema>;

const err = (key: string) => ({ ok: false as const, error: i18n.t(`strength:error.${key}` as never) as unknown as string });

/** Replaces the sets of `workoutId` with `sets`, in order; an empty list removes them. */
export async function saveSets(c: ActionCtx, workoutId: string, startTs: number, sets: SetInput[]): Promise<ActionResult<{ count: number }>> {
  if (!workoutId || !Number.isFinite(startTs)) return err("invalid");
  if (sets.length > MAX_SETS) return err("tooMany");
  const parsed = z.array(SetSchema).safeParse(sets);
  if (!parsed.success) return err("invalid");
  if (parsed.data.some((s) => !exerciseOf(s.exerciseId) && !(isCustom(s.exerciseId) && s.exerciseId.length > 7))) return err("invalid");
  const rows: StrengthSet[] = parsed.data.map((s, setIndex) => ({ id: newId(), workoutId, exerciseId: s.exerciseId, setIndex, reps: s.reps, weightKg: s.weightKg, rpe: s.rpe, ts: s.ts ?? Math.floor(startTs) }));
  await c.store.workouts.putSets(workoutId, rows);
  return { ok: true, data: { count: rows.length } };
}
