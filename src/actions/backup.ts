// Backup and restore (#109): one JSON file with everything Pulse holds that Health Connect does not, so a new phone
// gets it back. Health data itself (heart rate, sleep, workouts from other apps) is not in it: the new phone imports
// that from Health Connect again and the scores are worked out again from it.
//
// In the file: the profile (without the photo, a file on the old phone), the journal and its tags, what was logged in
// Pulse (moods, symptoms, food, notes; not what other apps logged), the workouts recorded in Pulse with their heart
// rate, the Coach's chats and memories, and the settings in BACKUP_SETTINGS. Never the Coach's API key, the Health
// Connect tokens or the telemetry id. Pure: the file and AsyncStorage side is backupFile.ts.
import type { CoachMemoryRow, JournalTagRow, LoggedEntryRow, Store } from "@/data/store";
import type { JournalEntry, Profile } from "@/data/types";
import type { RecordedWorkout, WorkoutSample } from "@/live/workout";

export const BACKUP_VERSION = 1;

/** The AsyncStorage keys a backup carries: the person's choices, never tokens, caches or ids. */
export const BACKUP_SETTINGS = [
  "pulse.theme",
  "pulse.language",
  "pulse.goals",
  "pulse.weeklyPlan",
  "pulse.nutrition.targets",
  "pulse.dashboard",
  "pulse.home.layout",
  "pulse.journal.hidden",
  "pulse.background.settings",
  "pulse.breathe.log",
  "pulse.workout.log",
  "pulse.breathe.haptics",
  "pulse.workout.haptics",
  "pulse.workout.hrAlert",
  "pulse.telemetry",
] as const;

export type Backup = {
  app: "pulse";
  kind: "backup";
  version: number;
  createdAt: number;
  profile: Profile | null;
  journal: JournalEntry[];
  tags: JournalTagRow[];
  logs: LoggedEntryRow[];
  workouts: { session: RecordedWorkout; samples: WorkoutSample[]; cursor: number }[];
  coach: { chats: { id: string; title: string; updatedAt: number; messages: unknown[] }[]; memories: CoachMemoryRow[] };
  settings: Record<string, string>;
};

const ALL = 1_000_000;

export async function collectBackup(store: Store, settings: Record<string, string | null>, now = Date.now()): Promise<Backup> {
  const profile = await store.getProfile();
  // Finished recordings only: one still running belongs to the old phone's recording service.
  const sessions = (await store.workouts.list(ALL)).filter((w) => w.status === "completed");
  const chats = await store.coachChats(ALL);
  return {
    app: "pulse",
    kind: "backup",
    version: BACKUP_VERSION,
    createdAt: now,
    profile: profile && { ...profile, photo: null },
    journal: await store.allJournal(),
    tags: await store.journalTags(),
    logs: (await store.loggedEntries(0, ALL)).filter((r) => r.source === "pulse"),
    workouts: await Promise.all(sessions.map(async (session) => ({ session, samples: await store.workouts.samples(session.id), cursor: await store.workouts.cursor(session.id) }))),
    coach: {
      chats: await Promise.all(chats.map(async (c) => ({ ...c, messages: (await store.coachChatMessages(c.id)) ?? [] }))),
      memories: await store.coachMemories(),
    },
    settings: Object.fromEntries(BACKUP_SETTINGS.flatMap((k) => (typeof settings[k] === "string" ? [[k, settings[k]]] : []))),
  };
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

/** The file's backup, or throws "invalidBackup" (not Pulse's, or from a newer Pulse). */
export function parseBackup(text: string): Backup {
  let x: unknown;
  try {
    x = JSON.parse(text);
  } catch {
    throw new Error("invalidBackup");
  }
  if (!isObj(x) || x.app !== "pulse" || x.kind !== "backup" || typeof x.version !== "number" || x.version > BACKUP_VERSION) throw new Error("invalidBackup");
  const coach = isObj(x.coach) ? x.coach : {};
  const settings = isObj(x.settings) ? x.settings : {};
  return {
    app: "pulse",
    kind: "backup",
    version: x.version,
    createdAt: Number(x.createdAt) || 0,
    profile: isObj(x.profile) && typeof x.profile.birthDate === "string" && typeof x.profile.timeZone === "string" ? (x.profile as Profile) : null,
    journal: arr(x.journal).filter((j): j is JournalEntry => isObj(j) && typeof j.day === "string" && typeof j.tag === "string" && typeof j.value === "number"),
    tags: arr(x.tags).filter((t): t is JournalTagRow => isObj(t) && typeof t.tag === "string" && typeof t.label === "string"),
    logs: arr(x.logs).filter((l): l is LoggedEntryRow => isObj(l) && typeof l.id === "string" && typeof l.type === "string" && typeof l.ts === "number" && typeof l.day === "string"),
    workouts: arr(x.workouts).filter((w): w is Backup["workouts"][number] => isObj(w) && isObj(w.session) && typeof w.session.id === "string" && Array.isArray(w.samples)),
    coach: {
      chats: arr(coach.chats).filter((c): c is Backup["coach"]["chats"][number] => isObj(c) && typeof c.id === "string" && Array.isArray(c.messages)),
      memories: arr(coach.memories).filter((m): m is CoachMemoryRow => isObj(m) && typeof m.id === "string" && typeof m.text === "string"),
    },
    // Only the keys Pulse backs up, so a hand-edited file cannot set anything else.
    settings: Object.fromEntries(BACKUP_SETTINGS.flatMap((k) => (typeof settings[k] === "string" ? [[k, settings[k] as string]] : []))),
  };
}

/**
 * Writes the backup's rows into `store`, over what is there with the same keys; the rest stays. The backup's profile
 * replaces the one set up on this phone (keeping this phone's photo); without one, this phone's stays.
 */
export async function restoreRows(store: Store, b: Backup): Promise<{ profile: Profile | null }> {
  const own = await store.getProfile();
  const profile = b.profile ? { ...b.profile, photo: own?.photo ?? null } : own;
  if (profile && profile !== own) await store.setProfile(profile);
  for (const j of b.journal) await store.setJournal(j);
  if (b.tags.length) {
    await store.insertJournalTags(b.tags);
    await store.updateJournalTags(b.tags.map(({ tag, hidden, position, removed }) => ({ tag, hidden, position, removed })));
  }
  if (b.logs.length) await store.addLoggedEntries(b.logs.map((l) => ({ ...l, source: "pulse" })));
  for (const w of b.workouts) await store.workouts.ingest(w.session, w.samples, w.cursor);
  for (const c of b.coach.chats) await store.putCoachChat(c.id, c.title, c.messages, c.updatedAt);
  for (const m of b.coach.memories) await store.putCoachMemory(m);
  // The journal and logs feed stage 2: replay every day on the next run rather than from the last checkpoint.
  await store.putCheckpoint(null);
  return { profile };
}
