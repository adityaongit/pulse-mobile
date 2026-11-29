// Global search's Recent list: the ids of the last destinations opened, newest first. Kept on the phone as My Dashboard
// is (dashboard.ts): AsyncStorage "pulse.search.recent", read once. Ids only; what was typed is never stored.
import AsyncStorage from "@react-native-async-storage/async-storage";

export const RECENT_KEY = "pulse.search.recent";
const MAX = 6;

/** undefined until read. */
let saved: string[] | undefined;

const parse = (raw: string | null): string[] => {
  try {
    const v: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === "string").slice(0, MAX) : [];
  } catch {
    return [];
  }
};

/** The recent destination ids, newest first (the screen drops any the catalogue no longer has). */
export async function recentSearches(): Promise<string[]> {
  if (saved === undefined) saved = parse(await AsyncStorage.getItem(RECENT_KEY).catch(() => null));
  return saved;
}

/** Puts `id` first, keeping six; returns the new list. */
export async function addRecent(id: string): Promise<string[]> {
  const next = [id, ...(await recentSearches()).filter((k) => k !== id)].slice(0, MAX);
  saved = next;
  await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => undefined);
  return next;
}
