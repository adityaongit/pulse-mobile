// The felt cues of Breathe (expo-haptics; Android's vibrator under the app's VIBRATE permission). Breathe keeps noop's
// language (src/live/breath.ts): one light pulse on an inhale, two heavier ones on an exhale. Every call is
// fire-and-forget: a phone without a vibrator just stays quiet.
import * as Haptics from "expo-haptics";

/** Gap between the pulses of a two-pulse cue. */
const PULSE_GAP_MS = 140;

function pulses(n: number, style: Haptics.ImpactFeedbackStyle) {
  for (let i = 0; i < n; i++) setTimeout(() => void Haptics.impactAsync(style).catch(() => {}), i * PULSE_GAP_MS);
}

/** A breath cue of `loops` pulses (0 for a hold: nothing). */
export function breathCue(loops: number) {
  if (loops <= 0) return;
  pulses(loops, loops > 1 ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
}

/** The end of a breathing session. */
export const sessionDone = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
