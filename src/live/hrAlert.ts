// Heart-rate alerts during a recorded workout (#108, #166): pick a zone or your own bpm limits at Start, and a
// vibration, a sound or both when the heart rate stays outside them (src/screens/workout/StartActivityScreen.tsx). The
// check runs in the native recording service (WorkoutService.kt), so it works with the screen off. The choice is
// remembered for the next workout.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { zonesOf } from "@/core/engine/strain";

const KEY = "pulse.workout.hrAlert";
export const ALERT_ZONES = [1, 2, 3, 4, 5] as const;
export type AlertZone = (typeof ALERT_ZONES)[number];
export const ALERT_CUES = ["vibrate", "sound", "both"] as const;
export type AlertCue = (typeof ALERT_CUES)[number];

/** `low` and `high` as typed, for "custom"; either may be blank (no limit on that side). */
export type AlertChoice = { on: AlertZone | "custom" | null; low: string; high: string; cue: AlertCue };
/** What the recording service gets (its start config's `hrAlert`). */
export type HrAlert = { low: number; high: number; cue: AlertCue };

export const NO_ALERT: AlertChoice = { on: null, low: "", high: "", cue: "vibrate" };
/** The heart rates the recording service accepts, so the limits that can ever be crossed. */
const MIN = 30;
const MAX = 240;

/** The zone's bpm range: from its lower bound to just under the next zone's (Zone 5 to max HR). */
export function alertBand(zone: AlertZone, maxHr: number, own?: readonly number[] | null): { low: number; high: number } {
  const z = zonesOf(maxHr, own);
  return { low: z.lowest[zone - 1], high: zone === 5 ? z.maxHr : z.lowest[zone] - 1 };
}

/** The alert to start with: null when off, "invalid" when the typed limits make no range. */
export function alertOf(a: AlertChoice, maxHr: number, own?: readonly number[] | null): HrAlert | null | "invalid" {
  if (a.on === null) return null;
  if (a.on !== "custom") return { ...alertBand(a.on, maxHr, own), cue: a.cue };
  const bpm = (s: string, blank: number) => (s.trim() === "" ? blank : /^\d+$/.test(s.trim()) ? Number(s) : NaN);
  const [low, high] = [bpm(a.low, MIN), bpm(a.high, MAX)];
  if (!(low >= MIN && high <= MAX && low < high) || (low === MIN && high === MAX)) return "invalid";
  return { low, high, cue: a.cue };
}

const isZone = (v: unknown): v is AlertZone => (ALERT_ZONES as readonly unknown[]).includes(v);

/** The stored choice. Version 1.1 stored the zone alone ("2"), which an old backup still holds. */
export function parseAlert(raw: string | null): AlertChoice {
  let x: unknown;
  try {
    x = JSON.parse(raw ?? "null");
  } catch {
    return NO_ALERT;
  }
  if (isZone(x)) return { ...NO_ALERT, on: x };
  if (typeof x !== "object" || x === null) return NO_ALERT;
  const a = x as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" && /^\d{0,3}$/.test(v) ? v : "");
  return {
    on: a.on === "custom" || isZone(a.on) ? a.on : null,
    low: text(a.low),
    high: text(a.high),
    cue: ALERT_CUES.find((c) => c === a.cue) ?? "vibrate",
  };
}

export const savedAlert = async () => parseAlert(await AsyncStorage.getItem(KEY).catch(() => null));
export const saveAlert = (a: AlertChoice) => AsyncStorage.setItem(KEY, JSON.stringify(a)).catch(() => {});
