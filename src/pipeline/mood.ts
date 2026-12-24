// Logged moods as a journal behaviour (#151): "Pleasant mood". A day whose last logged mood is pleasant answers yes, one
// whose last mood is neutral or unpleasant answers no; a day without a mood, or a mood without a valence, says nothing.
// Journal impact (stage 2) and the insights' averages read it beside the check-in's answers, so mood joins the
// behaviours whose effect on the next day's Recovery, HRV and sleep Pulse measures.
import type { JournalEntry } from "@/data/types";
import type { LoggedEntryRow, Store } from "@/data/store";
import type { LogData } from "@/queries/log";

export const MOOD_TAG = "mood_pleasant";

export function moodEntries(rows: LoggedEntryRow[]): JournalEntry[] {
  const last = new Map<string, { ts: number; valence: LogData["moods"]["valence"] }>();
  for (const r of rows) {
    if (r.type !== "moods") continue;
    const { valence } = r.data as LogData["moods"];
    if (!valence) continue;
    const prev = last.get(r.day);
    if (!prev || r.ts >= prev.ts) last.set(r.day, { ts: r.ts, valence });
  }
  return [...last].map(([day, m]) => ({ day, tag: MOOD_TAG, value: m.valence === "PLEASANT" ? 1 : 0 }));
}

/** The journal's answers with the mood behaviour added. */
export async function journalWithMood(store: Store): Promise<JournalEntry[]> {
  // ponytail: every logged entry since 1970, newest first; a type filter in the Store if logs grow large.
  const [entries, logs] = await Promise.all([store.allJournal(), store.loggedEntries(0, 1_000_000)]);
  return [...entries, ...moodEntries(logs)];
}
