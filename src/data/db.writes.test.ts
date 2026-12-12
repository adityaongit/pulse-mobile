import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { expect, it, vi } from "vitest";
import { openStore } from "./db";

// node:sqlite behind expo-sqlite's async API, as in db.journal.test.ts. A statement whose first argument is "GATE"
// waits on `gate` first, so a test can act while that statement's transaction is open.
const io = vi.hoisted(() => ({ handles: new Set<DatabaseSync>(), gate: null as (() => Promise<void>) | null }));
vi.mock("expo-sqlite", () => ({
  openDatabaseAsync: async (name: string) => {
    const db = new DatabaseSync(name);
    io.handles.add(db);
    const run = async (sql: string, args: SQLInputValue[] = []) => {
      if (args[0] === "GATE") await io.gate?.();
      return db.prepare(sql).run(...args);
    };
    return {
      isInTransactionSync: () => db.isTransaction,
      execAsync: async (sql: string) => db.exec(sql),
      getAllAsync: async (sql: string, args: SQLInputValue[] = []) => db.prepare(sql).all(...args),
      getFirstAsync: async (sql: string, args: SQLInputValue[] = []) => db.prepare(sql).get(...args) ?? null,
      runAsync: run,
      prepareAsync: async (sql: string) => ({ executeAsync: (args: SQLInputValue[]) => run(sql, args), finalizeAsync: async () => {} }),
    };
  },
}));

function tempFile(onTestFinished: (fn: () => void) => void, name: string) {
  const dir = mkdtempSync(join(tmpdir(), "pulse-writes-"));
  onTestFinished(() => {
    close();
    io.gate = null;
    rmSync(dir, { recursive: true, force: true });
  });
  return join(dir, name);
}
function close() {
  for (const db of io.handles) db.close();
  io.handles.clear();
}

it("keeps a claimed dirty day until the clear, through a reopen and an upgrade, and a day marked again past it", async ({ onTestFinished }) => {
  const file = tempFile(onTestFinished, "dirty.db");
  // A database from before the claim column.
  const old = new DatabaseSync(file);
  old.exec("create table intraday_dirty (day text primary key); insert into intraday_dirty values ('2026-10-01');");
  old.close();

  expect(await (await openStore(file)).claimIntradayDirty()).toEqual(["2026-10-01"]);
  // The run dies here: its claimed mark is still there for the next one.
  close();
  const store = await openStore(file);
  expect(await store.claimIntradayDirty()).toEqual(["2026-10-01"]);
  // Marks that land while that run works, one on its day and one new, survive its clear.
  await store.markIntradayDirty(["2026-10-01", "2026-10-02"]);
  await store.clearIntradayDirty();
  expect(await store.claimIntradayDirty()).toEqual(["2026-10-01", "2026-10-02"]);
  await store.clearIntradayDirty();
  expect(await store.claimIntradayDirty()).toEqual([]);
});

it("a coach chat saved while a sync's transaction is open waits for it, and is not rolled back with it", async ({ onTestFinished }) => {
  const store = await openStore(tempFile(onTestFinished, "queue.db"));
  const [db] = io.handles;
  db.exec("create trigger fail_dirty before insert on intraday_dirty when new.day = 'GATE' begin select raise(abort, 'test failure'); end");
  let open = () => {};
  const reached = new Promise<void>((resolve) => {
    io.gate = () => {
      resolve();
      return new Promise<void>((r) => (open = r));
    };
  });
  const sync = store.markIntradayDirty(["2026-12-01", "GATE"]);
  await reached; // the sync's transaction is open, its first row written
  const chat = store.putCoachChat("chat-1", "Why is my HRV low?", [{ role: "user" }], 1);
  open();
  await expect(sync).rejects.toThrow("test failure");
  await chat;
  expect(await store.coachChatMessages("chat-1")).toEqual([{ role: "user" }]);
  expect(await store.claimIntradayDirty()).toEqual([]);
});
