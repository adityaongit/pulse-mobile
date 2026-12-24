// Heart-rate alerts during a recorded workout (#108): pick a zone at Start, and the phone vibrates when the heart rate
// stays outside it (src/screens/workout/StartActivityScreen.tsx). The check runs in the native recording service
// (WorkoutService.kt), so it works with the screen off. The zone is remembered for the next workout.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { zonesOf } from "@/core/engine/strain";

const KEY = "pulse.workout.hrAlert";
export const ALERT_ZONES = [1, 2, 3, 4, 5] as const;
export type AlertZone = (typeof ALERT_ZONES)[number];

/** The zone's bpm range: from its lower bound to just under the next zone's (Zone 5 to max HR). */
export function alertBand(zone: AlertZone, maxHr: number, own?: readonly number[] | null): { low: number; high: number } {
  const z = zonesOf(maxHr, own);
  return { low: z.lowest[zone - 1], high: zone === 5 ? z.maxHr : z.lowest[zone] - 1 };
}

export async function savedAlertZone(): Promise<AlertZone | null> {
  const v = Number(await AsyncStorage.getItem(KEY).catch(() => null));
  return (ALERT_ZONES as readonly number[]).includes(v) ? (v as AlertZone) : null;
}

export const saveAlertZone = (zone: AlertZone | null) => (zone ? AsyncStorage.setItem(KEY, String(zone)) : AsyncStorage.removeItem(KEY)).catch(() => {});
