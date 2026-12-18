// The Fitbit Air's battery for the header's band (src/ui/shells/SyncStatus.tsx), read over the band's private Bluetooth
// channel (modules/pulse-air). Each read opens a secure session that leaves Google Health's Alarms and band settings
// unable to sync for about a minute. So the read is paced: every 5 minutes while Pulse is open (every 2 while the band
// charges, when it is off the wrist anyway), on opening Data source when the last read is over a minute old, and at most
// hourly from the background task. The band has no broadcast to listen to instead: bonded to Google Health it does not
// advertise. Pulse reads only when a Fitbit Air is paired and Nearby devices is already granted (it never asks from here).
// The last reading is kept in AsyncStorage and shown for 12 hours; it is device status, not health data, and never goes
// to SQLite or telemetry. "Last charged" is the last reading that saw the band charging. A percent that rose since a
// reading that did not see it charging dates the charge to the gap between the two (`chargedAfter` to `chargedAt`); a
// rise after a charging reading is that same charge running on, so it keeps that reading's time.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useSyncExternalStore } from "react";
import { AppState, PermissionsAndroid, Platform } from "react-native";
import { report } from "@/lib/telemetry";
import { hasAir, readBattery } from "../../modules/pulse-air";

export type AirBattery = { percent: number; charging: boolean | null; at: number };
type Saved = { reading: AirBattery | null; triedAt: number; chargedAt?: number | null; chargedAfter?: number | null };
/** A charge Pulse saw: at `at`, or (from a rise between readings) some time after `after` and before `at`. */
export type Charge = { at: number; after: number | null };

export const KEY = "pulse.air.battery";
/** Between attempts, successful or not: from the background task and after a sync. */
export const READ_EVERY_MS = 60 * 60_000;
/** While Pulse is in the foreground. */
export const LIVE_EVERY_MS = 5 * 60_000;
/** While the last reading saw the band charging. */
export const CHARGING_EVERY_MS = 2 * 60_000;
/** On opening Data source, where the reading is the point of the page. */
export const OPEN_EVERY_MS = 60_000;
/** An older reading is not shown (the header falls back to the sync age). */
export const SHOW_FOR_MS = 12 * 60 * 60_000;
export const LOW_PERCENT = 20;
/** A rise this large between two readings means the band was charged in between (smaller ones may be noise). */
const CHARGE_RISE = 3;
/**
 * Failures that say nothing is wrong with Pulse: not reported. The Bluetooth link's own (a band out of range, a
 * handshake Google Health's sync got in the way of) were most of air.battery.failed and used the error quota.
 */
const EXPECTED = new Set(["AIR_NOT_FOUND", "BLUETOOTH_OFF", "BUSY", "UNAVAILABLE", "GATT_CONNECT", "GATT_DISCONNECTED", "HANDSHAKE_TIMEOUT", "TIMEOUT", "SUBSCRIBE", "TX"]);

export const dueForRead = (s: Saved | null, now: number, every = READ_EVERY_MS) => !s || now - s.triedAt >= every;
/** The reading to show, or null when there is none or it is too old to trust. */
export const shownBattery = (r: AirBattery | null, now: number) => (r && now - r.at < SHOW_FOR_MS ? r : null);
/** The charge this reading shows, else null: charging now, or up since a `prev` that was not charging. */
export function chargeSeen(prev: AirBattery | null, r: AirBattery): Charge | null {
  if (r.charging) return { at: r.at, after: null };
  if (!prev || prev.charging || r.percent - prev.percent < CHARGE_RISE) return null;
  return { at: r.at, after: prev.at };
}

let saved: Saved | null = null;
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Fills `saved` from AsyncStorage once (a save before it finishes wins). */
function load(): Promise<void> {
  loaded ??= AsyncStorage.getItem(KEY)
    .then((raw) => (raw ? (JSON.parse(raw) as Saved) : null))
    .catch(() => null)
    .then((s) => {
      saved ??= s;
      listeners.forEach((f) => f());
    });
  return loaded;
}

async function save(s: Saved) {
  saved = s;
  listeners.forEach((f) => f());
  await AsyncStorage.setItem(KEY, JSON.stringify(s)).catch(() => {});
}

function subscribe(f: () => void) {
  listeners.add(f);
  void load();
  return () => listeners.delete(f);
}

/** The last reading (any age: pass it through shownBattery with the current time). */
export function useAirBattery(): AirBattery | null {
  return useSyncExternalStore(subscribe, () => saved?.reading ?? null);
}

/** The band's last charge (see chargeSeen), or null. */
export function useAirLastCharged(): Charge | null {
  const at = useSyncExternalStore(subscribe, () => saved?.chargedAt ?? null);
  const after = useSyncExternalStore(subscribe, () => saved?.chargedAfter ?? null);
  return at === null ? null : { at, after };
}

let inflight: Promise<void> | null = null;

/** Reads the battery when `every` ms have passed since the last try. Never throws, never asks for a permission. */
export function refreshAirBattery(every = READ_EVERY_MS): Promise<void> {
  inflight ??= (async () => {
    try {
      if (Platform.OS !== "android") return;
      const now = Date.now();
      await load();
      if (!dueForRead(saved, now, every)) return;
      // Below Android 12 Bluetooth is an install-time permission.
      const granted = (Platform.Version as number) < 31 || (await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT));
      if (!granted || !hasAir()) return;
      await save({ ...saved, reading: saved?.reading ?? null, triedAt: now });
      try {
        const r = await readBattery();
        const reading = { percent: r.percent, charging: r.charging ?? null, at: Date.now() };
        const charge = chargeSeen(saved?.reading ?? null, reading);
        await save({ ...saved, reading, triedAt: now, ...(charge && { chargedAt: charge.at, chargedAfter: charge.after }) });
      } catch (e) {
        const code = (e as { code?: unknown })?.code;
        const reason = typeof code === "string" ? code : "unknown";
        if (!EXPECTED.has(reason)) void report("air.battery.failed", { reason }, { perVersion: true });
      }
    } catch {
      // Device status only: a failure leaves the header on the sync age.
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Keeps the reading fresh while Pulse is in the foreground: a check every minute, a read when one is due (see above). */
export function useLiveAirBattery() {
  useEffect(() => {
    const tick = () => {
      if (AppState.currentState === "active") void refreshAirBattery(saved?.reading?.charging ? CHARGING_EVERY_MS : LIVE_EVERY_MS);
    };
    tick();
    const id = setInterval(tick, 60_000);
    const sub = AppState.addEventListener("change", tick);
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);
}
