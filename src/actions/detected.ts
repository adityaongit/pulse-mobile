// Save a detected activity as a workout (#98): writes its window to Health Connect as an exercise session (walk, run, or
// "other" for cardio), the one type Pulse writes, then syncs, so it comes back through the import as a workout like any
// other. Detection drops a window that touches a workout, so the detected row goes once the session is imported.
import { i18n } from "@/i18n/config";
import { exerciseWriteAllowed, saveExercise } from "@/health/connect";
import { HC_EXERCISE } from "@/live/workout";
import { refresh } from "@/state/app";
import type { DetectedKind } from "@/core/algorithms/autoWorkout";

const TYPE = { walk: "walk", run: "run", cardio: "other" } as const satisfies Record<DetectedKind, keyof typeof HC_EXERCISE>;

/** `start` and `end` in ms. "denied" without the write permission (asked for first), "failed" when the write fails. */
export async function saveDetected(d: { kind: DetectedKind; start: number; end: number }): Promise<"saved" | "denied" | "failed"> {
  if (!(await exerciseWriteAllowed(true))) return "denied";
  const type = TYPE[d.kind];
  try {
    const id = await saveExercise({
      // The window's start: saving the same detected window twice updates one session.
      clientRecordId: `detected-${d.start}`,
      start: d.start,
      end: d.end,
      exerciseType: HC_EXERCISE[type],
      title: i18n.t(`workouts:recorder.types.${type}`),
    });
    if (!id) return "failed";
  } catch {
    return "failed";
  }
  void refresh().catch(() => {});
  return "saved";
}
