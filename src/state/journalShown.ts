// Whether the Journal shows (r/Pulse 1ymdxxt): off hides the Journal tab, Home's My Journal card and the round check-in
// button. Entries, logs and reminders stay as they are; turning it back on shows them again. AsyncStorage
// "pulse.journal.hidden", read once at start; shown is stored as nothing.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

const KEY = "pulse.journal.hidden";
let shown = true;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

void AsyncStorage.getItem(KEY)
  .then((v) => {
    if (v === "1") {
      shown = false;
      emit();
    }
  })
  .catch(() => {});

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useJournalShown = () => useSyncExternalStore(subscribe, () => shown);

export async function setJournalShown(on: boolean): Promise<void> {
  shown = on;
  emit();
  await (on ? AsyncStorage.removeItem(KEY) : AsyncStorage.setItem(KEY, "1")).catch(() => {});
}
