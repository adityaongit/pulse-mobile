// Recognises errors from a native SQLite connection that died under a live JS runtime (see `healing` in db.ts), and
// lock contention with another connection. Pure, so it can be tested without the native module.

/** Another connection (the background task's) holds the database: wait and retry, the connection itself is fine. */
export const isBusy = (e: unknown): boolean => /database is locked|SQLITE_BUSY|database table is locked/i.test(e instanceof Error ? e.message : String(e));

export const isDeadConnection = (e: unknown): boolean => {
  const m = e instanceof Error ? e.message : String(e);
  // expo-sqlite wraps a lock error the same way ("NativeDatabase.execAsync has been rejected → database is locked");
  // reopening for it would reset the write queue under writes still waiting in it.
  if (isBusy(m)) return false;
  // Not "has been rejected" alone: expo-sqlite words every native error that way, a constraint or a syntax error too,
  // and a reopen for one of those closed a live connection under reads still running on it (a native crash).
  return /NativeDatabase|NativeStatement/.test(m) && /NullPointerException|closed|AccessClosedResource/i.test(m);
};

/**
 * Runs `open` again after each delay while it fails busy; any other error, and the busy error after the last delay,
 * is thrown. Uses timers, so only for a runtime with a screen: a headless task never starts them (src/lib/yield.ts).
 */
export async function retryWhileBusy<T>(open: () => Promise<T>, delaysMs: number[], wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<T> {
  for (const ms of delaysMs) {
    try {
      return await open();
    } catch (e) {
      if (!isBusy(e)) throw e;
    }
    await wait(ms);
  }
  return open();
}
