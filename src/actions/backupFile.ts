// The file side of backup and restore (#109; the contents are backup.ts): writes the backup to the share sheet (Save
// to Files, Drive, mail), and reads one picked with the system file picker. A restore writes the rows, the settings,
// and then hands each setting that a screen keeps in memory to its own module, so it shows without a restart.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { i18n } from "@/i18n/config";
import { readChoice } from "@/i18n/language";
import { reportError } from "@/lib/telemetry";
import { appStore, dataChanged, rememberTheme, saveProfile, setLanguage } from "@/state/app";
import { parseGoals, updateGoals } from "@/state/goals";
import { setJournalShown } from "@/state/journalShown";
import { saveNutritionTargets } from "@/state/nutrition";
import { updatePlan } from "@/state/weeklyPlan";
import { parsePlan } from "@/core/algorithms/weeklyPlan";
import { parseCustomTargets } from "@/nutrition/targets";
import { applyTheme } from "@/ui/theme";
import { saveHomeLayout } from "./homeLayout";
import { saveDashboard } from "./dashboard";
import { BACKUP_SETTINGS, collectBackup, parseBackup, restoreRows } from "./backup";
import type { ActionResult } from "./journal";

export async function shareBackup(): Promise<ActionResult> {
  try {
    const settings = Object.fromEntries(await AsyncStorage.multiGet([...BACKUP_SETTINGS]));
    const backup = await collectBackup(appStore(), settings);
    const [{ File, Paths }, Sharing] = await Promise.all([import("expo-file-system"), import("expo-sharing")]);
    if (!(await Sharing.isAvailableAsync())) return { ok: false, error: i18n.t("errors:export.sharingUnavailable") };
    const name = `pulse-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const out = new File(Paths.cache, name);
    out.create({ overwrite: true });
    out.write(JSON.stringify(backup));
    await Sharing.shareAsync(out.uri, { mimeType: "application/json", dialogTitle: name });
    return { ok: true, data: undefined };
  } catch (e) {
    void reportError("backup.export_failed", e);
    return { ok: false, error: i18n.t("errors:backup.exportFailed") };
  }
}

/** Picks a backup and restores it; `ok: true` with false when the picker was closed. */
export async function restoreBackup(): Promise<ActionResult<boolean>> {
  let text: string;
  try {
    const { File } = await import("expo-file-system");
    const picked = await File.pickFileAsync({ mimeTypes: ["application/json", "application/octet-stream", "text/plain"] });
    if (picked.canceled) return { ok: true, data: false };
    text = await picked.result.text();
  } catch (e) {
    void reportError("backup.read_failed", e);
    return { ok: false, error: i18n.t("errors:backup.readFailed") };
  }
  let backup;
  try {
    backup = parseBackup(text);
  } catch {
    return { ok: false, error: i18n.t("errors:backup.notBackup") };
  }
  try {
    const { profile } = await restoreRows(appStore(), backup);
    await restoreSettings(backup.settings);
    // Saving the profile reruns the scores (the journal feeds stage 2), as a profile edit does.
    if (profile) await saveProfile(profile);
    else dataChanged();
    return { ok: true, data: true };
  } catch (e) {
    void reportError("backup.restore_failed", e);
    return { ok: false, error: i18n.t("errors:backup.restoreFailed") };
  }
}

async function restoreSettings(s: Record<string, string>): Promise<void> {
  await AsyncStorage.multiSet(Object.entries(s));
  const has = (k: string) => typeof s[k] === "string";
  const json = (k: string) => {
    try {
      return JSON.parse(s[k]!) as unknown;
    } catch {
      return null;
    }
  };
  if (has("pulse.goals")) await updateGoals(() => parseGoals(s["pulse.goals"]!));
  if (has("pulse.weeklyPlan")) await updatePlan(() => parsePlan(s["pulse.weeklyPlan"]!));
  if (has("pulse.nutrition.targets")) await saveNutritionTargets(parseCustomTargets(s["pulse.nutrition.targets"]!));
  if (has("pulse.journal.hidden")) await setJournalShown(s["pulse.journal.hidden"] !== "1");
  if (has("pulse.home.layout")) await saveHomeLayout(json("pulse.home.layout") as Parameters<typeof saveHomeLayout>[0]);
  const dashboard = json("pulse.dashboard");
  if (Array.isArray(dashboard)) await saveDashboard({ keys: dashboard.filter((k): k is string => typeof k === "string") }, []);
  if (has("pulse.theme")) {
    applyTheme(s["pulse.theme"]!);
    rememberTheme(s["pulse.theme"] as Parameters<typeof rememberTheme>[0]);
  }
  if (has("pulse.language")) await setLanguage(await readChoice());
}
