// What the person does with a detected activity (src/screens/activity/DetectedPage.tsx). Save it as a workout (#98), its
// type and times corrected first if need be (#164): Pulse writes an exercise session to Health Connect, the one type it
// writes, then syncs, so it comes back through the import as a workout like any other. Or dismiss a wrong one for good.
import { exerciseWriteAllowed, saveExercise } from "@/health/connect";
import { i18n } from "@/i18n/config";
import { HC_EXERCISE, type WorkoutType } from "@/live/workout";
import { dismissalRow, touches } from "@/queries/detected";
import { dataChanged, refresh, type ActionCtx } from "@/state/app";

/** Times in ms, as the screens hold them. */
type Span = { start: number; end: number };
const seconds = (s: Span) => ({ start: Math.floor(s.start / 1000), end: Math.ceil(s.end / 1000) });

/** Hides the detection now and after every rescore. */
export async function dismissDetected(c: ActionCtx, detected: Span): Promise<void> {
  await c.store.addLoggedEntries([dismissalRow(seconds(detected), c.timeZone, Math.floor(Date.now() / 1000))]);
  dataChanged();
}

/** "denied" without the write permission (asked for first), "failed" when the write fails. */
export async function saveDetected(c: ActionCtx, detected: Span, w: Span & { type: WorkoutType }): Promise<"saved" | "denied" | "failed"> {
  if (!(await exerciseWriteAllowed(true))) return "denied";
  try {
    const id = await saveExercise({
      // The detected start, not the edited one: saving the same detection twice updates one session.
      clientRecordId: `detected-${detected.start}`,
      start: w.start,
      end: w.end,
      exerciseType: HC_EXERCISE[w.type],
      title: i18n.t(`workouts:recorder.types.${w.type}`),
    });
    if (!id) return "failed";
  } catch {
    return "failed";
  }
  // Detection drops a window that a workout touches, so the row goes once the session is imported. A session moved clear
  // of the window doesn't touch it: the detection is dismissed instead, or it would stay beside the workout.
  if (!touches(detected, w)) await dismissDetected(c, detected).catch(() => {});
  void refresh().catch(() => {});
  return "saved";
}
