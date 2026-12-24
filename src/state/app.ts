import { clearWidgets, refreshWidgets } from "@/widgets/publish";
import { workoutNative, workoutNativeAvailable } from "../../modules/pulse-workouts";
import { i18n } from "@/i18n/config";
// App-wide state: the Store, the profile, where data comes from (Health Connect, or the demo generator for "Explore
// with sample data"), the sync + scoring run, and the query context the screens read with. Follows halo's
// src/state/app.tsx (boot, status, run serialisation, the data version, the foreground re-sync, the demo source) in
// Pulse's wiring style: one module-level state read with useSyncExternalStore, no provider. The live heart-rate ticker
// and BLE hook into `run` (src/background/runSync.ts) and `dataChanged`. The background task and the alerts share `run`'s
// body (runSync); boot registers the Store for the task and starts the background (src/background/startup.ts).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { markUiRuntime, onTaskRun, registerAppStore, runSync, type Source } from "@/background/runSync";
import { startBackground } from "@/background/startup";
import { deleteAllPhotos, deletePhoto } from "@/actions/photo";
import { openStore } from "@/data/db";
import { isBusy, retryWhileBusy } from "@/data/deadConnection";
import { memoStore } from "@/data/memo";
import { seedDemo } from "@/data/seed";
import type { Store } from "@/data/store";
import type { Profile, SyncState } from "@/data/types";
import { askPermissions, availability, permissionState, type Availability, type PermissionState } from "@/health/connect";
import { initI18n, type LanguageChoice } from "@/i18n/config";
import { localeFor, readChoice, resolveChoice, saveChoice } from "@/i18n/language";
import { setLocale } from "@/lib/locale";
import { seedDemoFood } from "@/data/seedFood";
import { forgetChanges } from "@/health/sync";
import { localDay } from "@/lib/time";
import { report, reportError, resetTelemetryId } from "@/lib/telemetry";
import type { DisplayPrefs } from "@/lib/units";
import { refreshAirBattery } from "@/health/airBattery";
import type { QueryCtx } from "@/queries/ctx";
import { ensureDefaultTags } from "@/queries/journal";
import { applyDisplay } from "./display";
import { SOURCE_KEY } from "./source";
import { checkForUpdate } from "./update";

export type { Source };
export type Status = "booting" | "needs_profile" | "needs_permissions" | "syncing" | "ready" | "error";
export type Progress = { step: string; done: number; total: number };

export type AppInfo = {
  status: Status;
  source: Source | null;
  store: Store | null;
  profile: Profile | null;
  sync: SyncState;
  /** The running sync's step and count, or null. */
  progress: Progress | null;
  /** The last run's (or connect's) failure, or null. */
  error: string | null;
  availability: Availability | null;
  /** The last completed sync's hints (e.g. "skipped_records:<Type>"), so Settings can explain them. */
  warnings: string[];
  /** A profile, a source and a first completed run: the tabs open. Until then onboarding shows. */
  onboarded: boolean;
  /** The saved theme choice, read at boot so Settings › App opens without waiting on storage. */
  theme: "system" | "light" | "dark" | "black";
};

const OWN_PROFILE_KEY = "pulse.ownProfile";

export const THEME_KEY = "pulse.theme";
const EMPTY_SYNC: SyncState = { lastSyncTs: null, firstDay: null, lastError: null };
/**
 * Coming back to the foreground after this long away re-imports (Health Connect gets new data while the app sleeps). Short,
 * so opening Pulse shows what a pull would; long enough that a trip to a picker or a share sheet does not resync.
 */
export const RESYNC_AWAY_MS = 60_000;

let state: AppInfo = {
  status: "booting",
  source: null,
  store: null,
  profile: null,
  sync: EMPTY_SYNC,
  progress: null,
  error: null,
  availability: null,
  warnings: [],
  onboarded: false,
  theme: "system",
};
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
function patch(p: Partial<AppInfo>) {
  if ("profile" in p) applyDisplay(p.profile ?? null);
  state = { ...state, ...p };
  for (const l of listeners) l();
}

/** The app state, or the part `select` picks (return a field or a primitive, so a re-render happens only when it changes). */
export function useApp(): AppInfo;
export function useApp<T>(select: (s: AppInfo) => T): T;
export function useApp<T>(select?: (s: AppInfo) => T) {
  return useSyncExternalStore(subscribe, () => (select ? select(state) : state));
}
export const appState = () => state;

// ── The data version ────────────────────────────────────────────────────────
// Bumped after every scoring run and every write a screen reads (a check-in, a log entry, the dashboard): every
// mounted screen's query reloads (src/screens/useScreen.ts).

let version = 0;
/** The local day the version last moved on: a run that stored nothing still moves it once that day is over. */
let versionDay: string | null = null;
const versionListeners = new Set<() => void>();
const localToday = () => (state.profile ? localDay(Math.floor(Date.now() / 1000), state.profile.timeZone) : null);
/** The widgets show the last sync's time, so they are published after every run, changed or not. */
const publishWidgets = () => {
  if (state.store && state.profile && state.source && state.onboarded) void refreshWidgets(queryCtx(), state.source);
};
export function dataChanged() {
  version++;
  versionDay = localToday();
  for (const l of versionListeners) l();
  publishWidgets();
}
const subscribeVersion = (l: () => void) => {
  versionListeners.add(l);
  return () => versionListeners.delete(l);
};
const inactiveSubscribe = () => () => {};
export const dataVersion = () => version;
export const useDataVersion = (active = true) => useSyncExternalStore(active ? subscribeVersion : inactiveSubscribe, dataVersion);

// The clock: moved after a run that stored nothing. The data stands, but time has passed since the screens read it, so
// a screen in view reads again when its result is past its age limit (values like "today" and "11m ago"). The data
// version does not move, so every other result stays and the reads stay memoised.
let clock = 0;
const clockListeners = new Set<() => void>();
function clockMoved() {
  clock++;
  for (const l of clockListeners) l();
}
const subscribeClock = (l: () => void) => {
  clockListeners.add(l);
  return () => clockListeners.delete(l);
};
export const appClock = () => clock;
export const useAppClock = (active = true) => useSyncExternalStore(active ? subscribeClock : inactiveSubscribe, appClock);

// ── Contexts ────────────────────────────────────────────────────────────────

/** The screens' reads, memoised per data version (src/data/memo.ts); made from the Store on first use. */
let readStore: Store | null = null;

/** The context the queries take. Throws `profile_missing` before onboarding (the root layout shows onboarding then). */
export function queryCtx(nowS = Math.floor(Date.now() / 1000)): QueryCtx {
  const { store, profile, sync } = state;
  if (!store || !profile) throw new Error("profile_missing");
  readStore ??= memoStore(store, dataVersion);
  return { store: readStore, profile, timeZone: profile.timeZone, today: localDay(nowS, profile.timeZone), now: nowS, sync };
}

/** What the actions (src/actions) need: the Store, the profile and its zone. */
export type ActionCtx = { store: Store; profile: Profile; timeZone: string; nowS?: () => number };
export function actionCtx(): ActionCtx {
  const { store, profile } = state;
  if (!store || !profile) throw new Error("profile_missing");
  return { store, profile, timeZone: profile.timeZone };
}

/** The open Store; throws before boot has opened it. */
export function appStore(): Store {
  if (!state.store) throw new Error("store_not_open");
  return state.store;
}

// ── The run ─────────────────────────────────────────────────────────────────

let running: Promise<void> | null = null;
/** Whether the run under way skips the import (a rescore after a finished workout). */
let runningScoreOnly = false;
export const isSyncing = () => running !== null;

/**
 * Import (Health Connect) and score; `scoreOnly` skips the import. Serialised: a second call joins the first, except a
 * full run asked for during a score-only one, which follows it (joining would skip the import it asked for).
 */
function run(scoreOnly = false): Promise<void> {
  if (running && runningScoreOnly && !scoreOnly) return running.catch(() => {}).then(() => run(false));
  if (running) return running;
  const { store, profile, source } = state;
  if (!store || !profile || !source) return Promise.resolve();
  const job = (async () => {
    let quiet = false;
    patch({ status: "syncing", error: null });
    try {
      const r = await runSync(store, profile, source, {
        timeZone: profile.timeZone,
        owner: "app",
        waitIfLocked: true,
        scoreOnly,
        seenSyncTs: state.sync.lastSyncTs,
        onProgress: (step, done, total) => patch({ progress: { step, done, total } }),
      });
      if (r.warnings.length) console.log("[sync]", r.warnings.join("; "));
      if (!r.ran) console.log("[run] skipped:", r.skipped);
      quiet = !!r.quiet;
      const sync = await store.getSyncState();
      patch({ status: "ready", progress: null, sync, warnings: r.ran && !r.unchanged ? r.warnings : state.warnings, onboarded: true });
      // Not awaited: the band's battery takes seconds and the sync's spinner shouldn't wait for it.
      if (!scoreOnly) void refreshAirBattery();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.warn("[run]", message);
      const sync = await store.getSyncState().catch(() => EMPTY_SYNC);
      // Scores from the last good run are still on disk, so stay usable and show the error.
      const usable = state.onboarded || sync.lastSyncTs !== null;
      patch({ status: usable ? "ready" : "error", error: message, progress: null, sync, onboarded: usable });
    } finally {
      running = null;
      // A run that stored nothing leaves every screen's result and the memoised reads standing: reloading them all
      // after each open and each return to the app held the JS thread just as the first taps landed. A failed or
      // skipped run counts as changed (it may have stored part of its work, or another runtime's run did), and so
      // does the first run after midnight, whose "today" is a new day. A run that follows the background task's in
      // another runtime is not quiet either (`seenSyncTs`).
      if (quiet && versionDay !== null && versionDay === localToday()) {
        clockMoved();
        publishWidgets();
      } else dataChanged();
    }
  })();
  running = job;
  runningScoreOnly = scoreOnly;
  return job;
}

// ── Boot ────────────────────────────────────────────────────────────────────

/**
 * Waits between tries to open the database while another runtime holds its writer (#139): a background sync's write, or
 * its storage upkeep's VACUUM, on the first launch after an update that has to migrate. Each try itself waits out
 * busy_timeout (5 s), so boot gives up after about half a minute and shows the error with a retry.
 */
const OPEN_RETRY_MS = [1000, 2000, 4000];
let booting = false;
/** The Store a failed boot already opened, so a retried boot does not open a second connection. */
let opened: Store | null = null;
/**
 * Opens the store, reads what's saved and decides the first screen; then refreshes in the background. Never two at once,
 * and not again once the store is up; a boot that failed before that runs again from the error screen's retry.
 */
export async function boot(applyTheme: (theme: string) => void): Promise<void> {
  if (booting || state.store) return;
  booting = true;
  // A retry keeps the error on screen, its button disabled, until the store is up (app/_layout.tsx).
  if (state.error) patch({ status: "booting" });
  try {
    await applyLanguage(await readChoice());
    let tries = 0;
    const st = (opened ??= await retryWhileBusy(() => {
      tries++;
      return openStore();
    }, OPEN_RETRY_MS));
    if (tries > 1) void report("db.open_busy", { tries });
    // Finish a requested full reset before importing any surviving native journal.
    if (workoutNativeAvailable && await workoutNative.resetPending()) {
      await st.workouts.clear();
      await workoutNative.finishReset();
    }
    // The background task reuses this connection when it fires while the app is up; the task registration and the
    // check-in reminder are made to match the saved settings.
    registerAppStore(st);
    // A background run in this runtime stored new scores: the screens' memoised reads and the sync time move on with it.
    onTaskRun(() => void st.getSyncState().then((sync) => { patch({ sync }); dataChanged(); }, () => {}));
    void startBackground();
    // This runtime has a screen: its syncs slice their work so taps and frames get through (src/lib/yield.ts).
    markUiRuntime();
    const [profile, source, sync, avail, theme] = await Promise.all([
      st.getProfile(),
      AsyncStorage.getItem(SOURCE_KEY).catch(() => null) as Promise<Source | null>,
      st.getSyncState(),
      availability().catch((): Availability => "unavailable"),
      AsyncStorage.getItem(THEME_KEY).catch(() => null),
    ]);
    if (theme) applyTheme(theme);
    patch({ theme: theme === "light" || theme === "dark" || theme === "black" ? theme : "system" });
    patch({ store: st, profile, source, sync, availability: avail, error: null });
    watchForeground();
    // Loaded here so the tests, in Node, never load expo-file-system.
    void import("@/lib/cacheSweep").then((m) => m.sweepCache()).catch(() => {});
    void checkForUpdate();
    if (!profile) { await clearWidgets(); return patch({ status: "needs_profile" }); }
    if (!source) { await clearWidgets(); return patch({ status: "needs_permissions" }); }
    if (source === "health_connect") {
      const perms = await permissionState().catch(() => null);
      if (!perms || perms.granted.length === 0) {
        // Connected before, and now Health Connect grants nothing: revoked in its settings, or its data was cleared.
        void report("sync.permission_lost", { read: perms ? "none" : "failed" });
        await clearWidgets();
        return patch({ status: "needs_permissions" });
      }
    }
    // Show the last scores at once; refresh in the background.
    const onboarded = sync.lastSyncTs !== null || source === "demo";
    patch({ status: onboarded ? "ready" : "syncing", onboarded });
    // The screens read from here on: a first run that stores nothing leaves what they read standing.
    versionDay = localToday();
    void run();
  } catch (e) {
    if (!state.store) void reportError("boot.failed", e, { opened: !!opened, busy: isBusy(e) });
    patch({ status: "error", error: e instanceof Error ? e.message : String(e) });
  } finally {
    booting = false;
  }
}

function watchForeground() {
  let backgroundAt: number | null = null;
  AppState.addEventListener("change", (next) => {
    if (next !== "active") {
      backgroundAt ??= Date.now();
      return;
    }
    const away = backgroundAt === null ? 0 : Date.now() - backgroundAt;
    backgroundAt = null;
    if (away > RESYNC_AWAY_MS && state.onboarded) void run();
    // Android lets the person change Pulse's language in the system settings while it runs: "Phone's language" follows it.
    void followPhoneLanguage();
    // At most once a day (src/state/update.ts): a phone left open for days still hears of a release.
    void checkForUpdate();
  });
}

// ── Actions ─────────────────────────────────────────────────────────────────

/** Saves the profile; the first one also creates the Journal's default behaviours. With a source, the scores rerun. */
export async function saveProfile(p: Profile): Promise<void> {
  const { store, source, profile } = state;
  if (!store) return;
  await store.setProfile(p);
  if (!profile) await ensureDefaultTags(store);
  patch({ profile: p, status: source ? "syncing" : "needs_permissions" });
  dataChanged();
  if (source) void run();
}

/** Sets or removes the profile photo (src/actions/photo.ts). No rescore: the photo is only shown. The old file goes. */
export async function setPhoto(photo: string | null): Promise<void> {
  const { store, profile } = state;
  if (!store || !profile) return;
  const p = { ...profile, photo };
  await store.setProfile(p);
  patch({ profile: p });
  if (profile.photo && profile.photo !== photo) deletePhoto(profile.photo);
}

/** Remembers the theme the person picked, for the Settings row to open on after a remount. */
export const rememberTheme = (theme: AppInfo["theme"]) => patch({ theme });

/** Sets the units and the clock (Settings › App). No rescore: the scores are stored in metric; every screen redraws. */
export async function setDisplay(display: DisplayPrefs): Promise<void> {
  const { store, profile } = state;
  if (!store || !profile) return;
  const p = { ...profile, display };
  await store.setProfile(p);
  patch({ profile: p });
  dataChanged();
}

/** Starts i18next and the formatters' locale in what `choice` means (the phone's language for "auto"). */
async function applyLanguage(choice: LanguageChoice): Promise<void> {
  const language = resolveChoice(choice);
  initI18n(language);
  setLocale(localeFor(language));
}

/** On coming back to the app: when the choice is "Phone's language", apply the phone's (per-app) language if it changed. */
async function followPhoneLanguage(): Promise<void> {
  if ((await readChoice()) !== "auto") return;
  const language = resolveChoice("auto");
  if (language === i18n.language) return;
  await applyLanguage("auto");
  dataChanged();
}

/** Sets the language (Settings › App), kept on the device. No rescore: scores are numbers; every cached view model is rebuilt. */
export async function setLanguage(choice: LanguageChoice): Promise<void> {
  // The write starts first (storage runs reads and writes in order, so the Settings row, remounted by the switch, reads the
  // new choice) but is not waited for: the screens switch at once.
  const saved = saveChoice(choice);
  await applyLanguage(choice);
  dataChanged();
  await saved;
}

/** "Explore with sample data": halo's demo person, 180 days, no Health Connect needed. */
export async function exploreSample(): Promise<void> {
  const { store, profile, source } = state;
  if (!store) return;
  patch({ status: "syncing", error: null, progress: { step: i18n.t("errors:state.generatingSample"), done: 0, total: 1 } });
  try {
    // The demo data belongs to a demo person with their own profile; keep the person's own to restore later.
    if (profile && source !== "demo") await AsyncStorage.setItem(OWN_PROFILE_KEY, JSON.stringify(profile));
    if (running) await running.catch(() => {});
    await store.clearAll();
    // Only after the clear succeeds: a cleared source over rows that survived would let real data land on demo data.
    await AsyncStorage.removeItem(SOURCE_KEY);
    await clearWidgets();
    await forgetChanges();
    const timeZone = profile?.timeZone ?? deviceTimeZone();
    const today = localDay(Date.now() / 1000, timeZone);
    const demo = await seedDemo(store, { today, timeZone });
    await seedDemoFood(store, { today, timeZone, now: Math.floor(Date.now() / 1000) });
    await ensureDefaultTags(store);
    await AsyncStorage.setItem(SOURCE_KEY, "demo");
    patch({ profile: demo, source: "demo" });
  } catch (e) {
    patch({ status: "error", error: e instanceof Error ? e.message : String(e), progress: null });
    throw e;
  }
  await run();
}

/**
 * Shows the Health Connect permission sheet, then imports and scores. False when nothing was granted (the sample data,
 * if any, stays). Leaving the sample data: the demo rows go and the person's own profile comes back; with none saved
 * (they explored first) onboarding asks for it, and the import starts once it is saved.
 */
export async function connectHealth(): Promise<PermissionState | null> {
  const { store } = state;
  if (!store) return null;
  const perms = await askPermissions();
  if (perms.granted.length === 0) {
    patch({ error: i18n.t("errors:state.permissionsDenied") });
    return perms;
  }
  let profile = state.profile;
  if (state.source === "demo") {
    const own = await AsyncStorage.getItem(OWN_PROFILE_KEY).catch(() => null);
    if (running) await running.catch(() => {});
    await store.clearAll();
    // Only after the clear succeeds: a cleared source over rows that survived would let real data land on demo data.
    await AsyncStorage.removeItem(SOURCE_KEY);
    await clearWidgets();
    await AsyncStorage.removeItem(OWN_PROFILE_KEY).catch(() => {});
    profile = own ? (JSON.parse(own) as Profile) : null;
    if (profile) {
      await store.setProfile(profile);
      await ensureDefaultTags(store);
    }
  }
  await AsyncStorage.setItem(SOURCE_KEY, "health_connect");
  patch({ profile, source: "health_connect", error: null, sync: await store.getSyncState(), onboarded: false, status: profile ? "syncing" : "needs_profile" });
  dataChanged();
  if (profile) await run();
  return perms;
}

/** Re-imports recent days and rescores (Sync now, pull to sync). Joins a run in flight. */
export const refresh = (): Promise<void> => run();
/** Rescores what the store holds without reading Health Connect (the dirty days only), then publishes it. */
export const rescore = (): Promise<void> => run(true);

/** Re-reads the whole history window from Health Connect (for data an app shared late), then rescores. */
export async function reimport(): Promise<void> {
  if (state.source === "health_connect") await forgetChanges();
  await run();
}

/** Deletes every row and setting: the app starts again at onboarding. */
export async function reset(): Promise<void> {
  const { store } = state;
  if (running) await running.catch(() => {});
  const { workoutRecorder } = await import("@/live/workoutRecorder");
  if (workoutNativeAvailable) await workoutNative.beginReset();
  // A poll that began before beginReset could still be ingesting; any later one sees the reset and stops.
  await workoutRecorder.settle();
  if (store) await store.workouts.clear();
  if (workoutNativeAvailable) await workoutNative.finishReset();
  workoutRecorder.clearView();
  if (store) await store.clearAll();
  await clearWidgets();
  deleteAllPhotos();
  await AsyncStorage.multiRemove([SOURCE_KEY, OWN_PROFILE_KEY]).catch(() => {});
  await forgetChanges();
  await resetTelemetryId();
  patch({ status: "needs_profile", profile: null, source: null, sync: EMPTY_SYNC, error: null, warnings: [], onboarded: false });
  dataChanged();
}

export const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

const STEP_LABEL = {
  write: "errors:state.stepWrite",
  done: "errors:state.stepDone",
  stage1: "errors:state.stepStage1",
  stage2: "errors:state.stepStage2",
  journal: "errors:state.stepJournal",
} as const;

/** A sync or scoring step ("read:HeartRate", "stage2"…) as a short line (halo's progressLabel, without the count). */
export const stepLabel = (step: string): string => {
  if (step.startsWith("read:day:")) return i18n.t("errors:state.readingDay");
  if (step.startsWith("read:")) {
    const type = step.slice(5);
    const what = i18n.exists(`errors:readType.${type}`) ? i18n.t(`errors:readType.${type as "Steps"}`) : type.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
    return i18n.t("errors:state.reading", { what });
  }
  return Object.hasOwn(STEP_LABEL, step) ? i18n.t(STEP_LABEL[step as keyof typeof STEP_LABEL]) : step;
};
