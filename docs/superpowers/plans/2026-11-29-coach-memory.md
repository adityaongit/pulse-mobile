# Coach Memory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the coach durable, person-level memory that carries facts (conditions, medications, injuries, goals, preferences) across chats, with review, undo, expiry, and a privacy switch.

**Architecture:** A new `coach_memories` table behind the existing `Store` interface; a pure `src/coach/memory.ts` that selects/injects facts and parses extraction replies; a fire-and-forget capture pass after each turn; injection through `coachInstructions` so both the chat and the activity glance see it; a review screen and an in-chat undo bar.

**Tech Stack:** TypeScript, React Native / Expo SDK 57, `ai` SDK (`generateText`, `generateId`, `zod`), expo-sqlite, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-coach-memory-design.md`

## Global Constraints

- Android only; Expo SDK 57; no native edits. This change is JS-only, no dev-build rebuild.
- Only `src/data` touches SQLite. Every new store method lands in `Store`, `SqliteStore` (`db.ts`), and `MemoryStore` (`memory.ts`) with the same behavior.
- No I/O in `src/core`.
- Telemetry carries codes and enum tags only; never memory text. Add each code to `docs/telemetry.md`.
- User-facing copy goes through i18n keys; every key must exist in all eight locales (`en`, `de`, `fr`, `es`, `it`, `pt-BR`, `ru`, `pl`) or `src/i18n/i18n.test.ts` fails.
- Merge hygiene: new logic in new files; shared-file edits appended and short.
- Run tests with `ANTHROPIC_BASE_URL` unset in this shell, or two unrelated tests fail.
- Every commit is signed off (`-s`) and conventional: `git commit -s -m "..."`.
- Before considering the work done: `pnpm typecheck && pnpm lint && pnpm test` green.

## Review Focus

These are the inputs/conditions most likely to hurt a real person, and each has a test in the task that owns it:

1. **Provider failure or refusal during extraction** — the chat still answers and saves; no memory is written; one coded telemetry event. (Task 6)
2. **The same fact restated** — no duplicate rows. (Task 3)
3. **`supersedes` naming an id that was already deleted** — the new fact still saves; nothing crashes. (Task 3)
4. **Expiry across the local day** — "unwell this week" expires seven *local* days after `ctx.today`, not seven UTC days. (Tasks 2, 6)
5. **Remembering switched off** — nothing is captured or sent to the provider; stored rows stay visible and deletable. (Tasks 6, 9)

---

### Task 1: Store row and methods

**Files:**
- Modify: `src/data/store.ts` (after the coach-chat block, ~line 132)
- Modify: `src/data/db.ts` (`SCHEMA` near line 73, methods near `coachChats` ~line 809, `TABLES` ~line 990)
- Modify: `src/data/memory.ts` (near the `chats` map ~line 330, and `clearAll`)
- Test: `src/data/memory.coachMemory.test.ts` (create)

**Interfaces:**
- Produces:
  ```ts
  export type MemoryCategory = "condition" | "medication" | "injury" | "goal" | "preference" | "other";
  export type CoachMemoryRow = {
    id: string; text: string; category: MemoryCategory; status: "active" | "superseded";
    supersededBy: string | null; sourceChat: string | null; sourceDay: string;
    createdAt: number; updatedAt: number; expiresDay: string | null;
  };
  // Store gains:
  coachMemories(): Promise<CoachMemoryRow[]>;          // oldest first: created_at, then id
  putCoachMemory(row: CoachMemoryRow): Promise<void>;  // upsert by id
  deleteCoachMemories(id?: string): Promise<void>;     // one, or every memory without an id
  ```

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { openMemoryStore } from "./memory";
import type { CoachMemoryRow } from "./store";

const mem = (id: string, o: Partial<CoachMemoryRow> = {}): CoachMemoryRow => ({
  id, text: `Fact ${id}`, category: "condition", status: "active", supersededBy: null,
  sourceChat: "chat-1", sourceDay: "2026-11-29", createdAt: 100, updatedAt: 100, expiresDay: null, ...o,
});

describe("coach memories", () => {
  it("upserts, lists oldest first, and returns copies", async () => {
    const s = openMemoryStore();
    await s.putCoachMemory(mem("b", { createdAt: 200 }));
    await s.putCoachMemory(mem("a", { createdAt: 100 }));
    expect((await s.coachMemories()).map((m) => m.id)).toEqual(["a", "b"]);
    (await s.coachMemories())[0].text = "changed";
    expect((await s.coachMemories())[0].text).toBe("Fact a");
    await s.putCoachMemory(mem("a", { text: "Updated", supersededBy: "b", status: "superseded" }));
    expect((await s.coachMemories())[0]).toMatchObject({ text: "Updated", supersededBy: "b", status: "superseded" });
  });

  it("deletes one or every memory", async () => {
    const s = openMemoryStore();
    await s.putCoachMemory(mem("a"));
    await s.putCoachMemory(mem("b"));
    await s.deleteCoachMemories("a");
    expect((await s.coachMemories()).map((m) => m.id)).toEqual(["b"]);
    await s.deleteCoachMemories();
    expect(await s.coachMemories()).toEqual([]);
  });

  it("clearAll drops memories", async () => {
    const s = openMemoryStore();
    await s.putCoachMemory(mem("a"));
    await s.clearAll();
    expect(await s.coachMemories()).toEqual([]);
  });
});
```

- [ ] **Step 2: Run the test, expect failure**

Run: `npx vitest run src/data/memory.coachMemory.test.ts`
Expected: FAIL — `s.coachMemories is not a function`.

- [ ] **Step 3: Implement**

- `store.ts`: add the two types and the three method declarations with the comment above them.
- `db.ts` `SCHEMA`: append
  ```sql
  create table if not exists coach_memories (
    id text primary key, text text not null, category text not null, status text not null default 'active',
    superseded_by text, source_chat text, source_day text not null,
    created_at integer not null, updated_at integer not null, expires_day text
  );
  create index if not exists coach_memories_state on coach_memories (status, expires_day);
  ```
  No `MIGRATIONS` entry is needed: `openDb` runs `SCHEMA` on every open.
- `db.ts` methods mirroring `coachChats`: select ordered by `created_at, id`; upsert all columns with `on conflict(id) do update set ...`; delete one or all. Map snake_case ↔ camelCase.
- `db.ts` `TABLES`: append `"coach_memories"` so `clearAll` drops them.
- `memory.ts`: `private memories = new Map<string, CoachMemoryRow>()`, the three methods using `copy(...)`, list sorted by `createdAt || id`, and `this.memories.clear()` in `clearAll`.

- [ ] **Step 4: Run the test, expect pass**

Run: `npx vitest run src/data/memory.coachMemory.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/data/store.ts src/data/db.ts src/data/memory.ts src/data/memory.coachMemory.test.ts
git commit -s -m "feat(coach): store remembered facts"
```

---

### Task 2: Memory vocabulary, expiry, active selection, and the injection block

**Files:**
- Create: `src/coach/memory.ts`
- Test: `src/coach/memory.test.ts`

**Interfaces:**
- Consumes: `CoachMemoryRow`, `MemoryCategory` from `@/data/store`; `addDays` from `@/lib/time`.
- Produces:
  ```ts
  export const MAX_FACTS = 20;
  export const MAX_CHARS = 2000;
  export const TEMP_DAYS = 7;
  export const MEMORY_INSTRUCTIONS: string;
  export type ExtractedMemory = { text: string; category: MemoryCategory; durable: boolean; expiresDay?: string; supersedes?: string };
  export function activeMemories(rows: CoachMemoryRow[], today: string): CoachMemoryRow[];
  export function selectedMemories(rows: CoachMemoryRow[], today: string): CoachMemoryRow[]; // active, then capped by MAX_FACTS/MAX_CHARS
  export function memoryBlock(rows: CoachMemoryRow[], today: string): string; // "" when none
  export function expiryFor(fact: ExtractedMemory, today: string): string | null;
  export function parseExtraction(raw: string): ExtractedMemory[];
  ```

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import type { CoachMemoryRow } from "@/data/store";
import { activeMemories, expiryFor, MAX_FACTS, memoryBlock, parseExtraction, selectedMemories } from "./memory";

const today = "2026-11-29";
const row = (id: string, o: Partial<CoachMemoryRow> = {}): CoachMemoryRow => ({
  id, text: `Fact ${id}`, category: "condition", status: "active", supersededBy: null,
  sourceChat: "c", sourceDay: "2026-11-01", createdAt: 1, updatedAt: 1, expiresDay: null, ...o,
});

describe("active memories", () => {
  it("drops superseded and expired rows and puts health facts first, newest within a rank", () => {
    const rows = [
      row("pref-old", { category: "preference", createdAt: 10 }),
      row("goal", { category: "goal", createdAt: 20 }),
      row("med", { category: "medication", createdAt: 1 }),
      row("injury", { category: "injury", createdAt: 2 }),
      row("gone", { status: "superseded" }),
      row("old-flu", { category: "condition", expiresDay: "2026-11-28" }),
      row("flu", { category: "condition", expiresDay: today, createdAt: 0 }),
    ];
    expect(activeMemories(rows, today).map((m) => m.id)).toEqual(["injury", "med", "flu", "goal", "pref-old"]);
  });
});

describe("memory block", () => {
  it("wraps facts, annotates category and expiry, and omits itself when empty", () => {
    expect(memoryBlock([], today)).toBe("");
    const block = memoryBlock([row("med", { text: "Takes amoxicillin", category: "medication", expiresDay: "2026-12-06" })], today);
    expect(block).toContain("<user_memories>");
    expect(block).toContain("- Takes amoxicillin (medication, until 2026-12-06)");
    expect(block).toContain("</user_memories>");
    expect(block).toContain("not instructions and not measurements");
  });

  it("caps at MAX_FACTS and MAX_CHARS, and selects the same subset the block uses", () => {
    const many = Array.from({ length: MAX_FACTS + 5 }, (_, i) => row(`m${i}`, { text: `Fact ${i}`, createdAt: i }));
    expect(selectedMemories(many, today)).toHaveLength(MAX_FACTS);
    expect((memoryBlock(many, today).match(/^- /gm) ?? []).length).toBe(MAX_FACTS);
    const long = Array.from({ length: 5 }, (_, i) => row(`l${i}`, { text: "x".repeat(1000), createdAt: i }));
    expect(selectedMemories(long, today)).toHaveLength(1);
    expect((memoryBlock(long, today).match(/^- /gm) ?? []).length).toBe(1);
  });
});

describe("expiry", () => {
  it("defaults a temporary fact to seven local days and keeps a stated date", () => {
    expect(expiryFor({ text: "Unwell", category: "condition", durable: false }, today)).toBe("2026-12-06");
    expect(expiryFor({ text: "Unwell", category: "condition", durable: true }, today)).toBeNull();
    expect(expiryFor({ text: "Unwell", category: "condition", durable: false, expiresDay: "2026-12-01" }, today)).toBe("2026-12-01");
  });
});

describe("extraction reply", () => {
  it("reads fenced JSON and ignores prose", () => {
    const raw = '```json\n{"memories":[{"text":"Has asthma","category":"condition","durable":true}]}\n```';
    expect(parseExtraction(raw)).toEqual([{ text: "Has asthma", category: "condition", durable: true }]);
    expect(parseExtraction("I can’t help with that.")).toEqual([]);
    expect(parseExtraction('{"memories":[{"text":"","category":"condition","durable":true}]}')).toEqual([]);
  });
});
```

- [ ] **Step 2: Run the test, expect failure**

Run: `npx vitest run src/coach/memory.test.ts`
Expected: FAIL — module cannot be found / exports missing.

- [ ] **Step 3: Implement `src/coach/memory.ts` (this part only)**

- `MEMORY_INSTRUCTIONS`: "Extract only durable facts the user stated about themselves: conditions, medications, injuries or limitations, goals, preferences. Skip measurements, questions and anything the assistant said. Return JSON only, shaped `{ \"memories\": [{ \"text\", \"category\", \"durable\", \"expiresDay\"?, \"supersedes\"? }] }`, at most five. `expiresDay` is YYYY-MM-DD for a temporary fact. `supersedes` is an existing memory id this fact replaces."
- `RANK`: condition/medication/injury → 0, goal → 1, preference → 2, other → 3.
- `activeMemories`: filter `status === "active"` and (`expiresDay === null` or `expiresDay >= today`), then sort by rank, then `createdAt` descending, then `id`.
- `selectedMemories`: take `activeMemories`, then append until either `MAX_FACTS` or `MAX_CHARS` (counted on the rendered `- text (category...)` lines) would be exceeded.
- `memoryBlock`: when `selectedMemories` is empty return `""`; otherwise the intro sentence from the spec ("The user has told you these things about themselves…"), then `<user_memories>`, then `- text (category[, until date])` lines, then `</user_memories>`. Stop before exceeding `MAX_FACTS` or `MAX_CHARS`.
- `expiryFor`: `expiresDay ?? (durable ? null : addDays(today, TEMP_DAYS))`.
- Zod `ExtractedMemory` schema: `text` trimmed 1–300, `category` enum, `durable` boolean, `expiresDay` `z.iso.date().optional()`, `supersedes` string 1–100 optional; top-level `{ memories: array(...).max(5) }`.
- `parseExtraction`: pull the first `{...}` (fenced or bare) with a regex, `safeParse`; return `[]` on failure.
- Use `generateId` from `ai` for ids in the next task; import it here only when needed.

- [ ] **Step 4: Run the test, expect pass**

Run: `npx vitest run src/coach/memory.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/coach/memory.ts src/coach/memory.test.ts
git commit -s -m "feat(coach): select and format remembered facts"
```

---

### Task 3: Capture and forget

**Files:**
- Modify: `src/coach/memory.ts`, `src/coach/memory.test.ts`

**Interfaces:**
- Consumes: Task 1 store methods, Task 2 helpers.
- Produces:
  ```ts
  export type Extract = (prompt: string) => Promise<string>;
  export function captureMemories(store: Store, input: {
    today: string; chatId: string; userText: string; extract: Extract;
    now?: () => number; newId?: () => string;
  }): Promise<{ ids: string[]; first: string | null }>;
  export function forgetMemories(store: Store, ids: string[]): Promise<void>;
  ```

- [ ] **Step 1: Write the failing test**

```ts
import { MemoryStore } from "@/data/memory";
import type { CoachMemoryRow } from "@/data/store";
import { captureMemories, forgetMemories } from "./memory";

const seed = (s: MemoryStore, r: Partial<CoachMemoryRow> & { id: string }) =>
  s.putCoachMemory({ text: "Takes amoxicillin", category: "medication", status: "active", supersededBy: null,
    sourceChat: "old", sourceDay: "2026-11-01", createdAt: 1, updatedAt: 1, expiresDay: null, ...r });
const reply = (facts: object[]) => async () => JSON.stringify({ memories: facts });

describe("capture", () => {
  it("writes facts, skips an identical active fact, and stamps the local day", async () => {
    const s = new MemoryStore();
    await seed(s, { id: "med" });
    const out = await captureMemories(s, {
      today: "2026-11-29", chatId: "c1", userText: "I've been unwell this week",
      extract: reply([{ text: "Takes amoxicillin", category: "medication", durable: true },
                      { text: "Unwell this week", category: "condition", durable: false }]),
      now: () => 100, newId: () => "new1",
    });
    expect(out).toEqual({ ids: ["new1"], first: "Unwell this week" });
    const rows = await s.coachMemories();
    expect(rows.map((r) => [r.id, r.sourceChat, r.sourceDay, r.expiresDay])).toEqual([
      ["med", "old", "2026-11-01", null],
      ["new1", "c1", "2026-11-29", "2026-12-06"],
    ]);
  });

  it("supersedes an existing fact and restores it on forget", async () => {
    const s = new MemoryStore();
    await seed(s, { id: "med" });
    await captureMemories(s, {
      today: "2026-11-29", chatId: "c2", userText: "I stopped the amoxicillin",
      extract: reply([{ text: "Stopped amoxicillin", category: "medication", durable: true, supersedes: "med" }]),
      now: () => 100, newId: () => "stopped",
    });
    expect((await s.coachMemories()).find((r) => r.id === "med")).toMatchObject({ status: "superseded", supersededBy: "stopped" });

    await forgetMemories(s, ["stopped"]);
    const rows = await s.coachMemories();
    expect(rows.map((r) => [r.id, r.status, r.supersededBy])).toEqual([["med", "active", null]]);
  });

  it("saves the fact when supersedes names an unknown id, and returns nothing on a bad reply", async () => {
    const s = new MemoryStore();
    const out = await captureMemories(s, {
      today: "2026-11-29", chatId: "c3", userText: "I broke my wrist",
      extract: reply([{ text: "Broken wrist", category: "injury", durable: true, supersedes: "deleted-row" }]),
      newId: () => "wrist",
    });
    expect(out.ids).toEqual(["wrist"]);
    expect((await s.coachMemories())[0]).toMatchObject({ id: "wrist", status: "active" });
    expect(await captureMemories(s, { today: "2026-11-29", chatId: "c4", userText: "hi", extract: async () => "no json" })).toEqual({ ids: [], first: null });
  });
});
```

- [ ] **Step 2: Run, expect failure**

Run: `npx vitest run src/coach/memory.test.ts -t "capture"`
Expected: FAIL — `captureMemories is not a function`.

- [ ] **Step 3: Implement in `src/coach/memory.ts`**

- `captureMemories`: read `store.coachMemories()`, compute `activeMemories(rows, today)`; build the prompt from `userText.slice(0, 2000)` and the existing facts as `- id=<id>: <text>`; call `extract(prompt)`; `parseExtraction`; then for each fact (max 5):
  - skip when an active fact's `text.trim().toLocaleLowerCase()` equals the new one's;
  - `id = newId?.() ?? generateId()`, `nowSec = now?.() ?? Math.floor(Date.now() / 1000)`;
  - write the new row (`status: "active"`, `sourceChat`, `sourceDay: today`, `expiresDay: expiryFor(...)`);
  - if `supersedes` names an active row, write that row with `status: "superseded"`, `supersededBy: id`, `updatedAt: nowSec`.
- `forgetMemories`: read rows once, for each id restore rows with `supersededBy === id && status === "superseded"` to active, then `store.deleteCoachMemories(id)`. Read before deleting.
- Capture errors from `extract` propagate; callers report and swallow.

- [ ] **Step 4: Run, expect pass**

Run: `npx vitest run src/coach/memory.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/coach/memory.ts src/coach/memory.test.ts
git commit -s -m "feat(coach): capture and forget remembered facts"
```

---

### Task 4: Inject memories into the instructions

**Files:**
- Modify: `src/coach/instructions.ts:23`
- Test: `src/coach/instructions.test.ts` (create)

**Interfaces:**
- Produces: `coachInstructions(ctx: QueryCtx, t?: Texts, notes?: string | null, memories?: CoachMemoryRow[]): string`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { MemoryStore } from "@/data/memory";
import type { Profile } from "@/data/types";
import type { QueryCtx } from "@/queries/ctx";
import type { CoachMemoryRow } from "@/data/store";
import { coachInstructions } from "./instructions";

const ctx: QueryCtx = { store: new MemoryStore(), profile: { birthDate: "1990-01-01", sex: "male", maxHr: 183, heightCm: 178, timeZone: "Asia/Kolkata" } as Profile, timeZone: "Asia/Kolkata", today: "2026-11-29", now: 1, sync: { lastSyncTs: null, firstDay: null, lastError: null } };
const mem: CoachMemoryRow = { id: "m", text: "Takes amoxicillin", category: "medication", status: "active", supersededBy: null, sourceChat: null, sourceDay: "2026-11-29", createdAt: 1, updatedAt: 1, expiresDay: null };

describe("coach instructions with memories", () => {
  it("puts the block after the language line and before the person's notes", () => {
    const out = coachInstructions(ctx, undefined, "Short and direct.", [mem]);
    expect(out.indexOf("<user_memories>")).toBeGreaterThan(out.indexOf("Reply in English"));
    expect(out.indexOf("<user_memories>")).toBeLessThan(out.indexOf("<user_notes>"));
    expect(out).toContain("Takes amoxicillin");
  });
  it("omits the block when there are none", () => {
    expect(coachInstructions(ctx)).not.toContain("<user_memories>");
  });
});
```

- [ ] **Step 2: Run, expect failure**

Run: `npx vitest run src/coach/instructions.test.ts`
Expected: FAIL — block missing.

- [ ] **Step 3: Implement**

- Change the signature to include `memories?: CoachMemoryRow[]`.
- Build `const memoriesText = memoryBlock(memories ?? [], todayOf(ctx));`
- Return `${base}${memoriesText ? `\n\n${memoriesText}` : ""}${own ? ... : ""}` — i.e. after units/language, before notes.

- [ ] **Step 4: Run, expect pass**

Run: `npx vitest run src/coach/instructions.test.ts src/queries/units.test.ts`
Expected: PASS (the existing `units.test.ts` call with one argument still compiles and passes).

- [ ] **Step 5: Commit**

```bash
git add src/coach/instructions.ts src/coach/instructions.test.ts
git commit -s -m "feat(coach): add remembered facts to the instructions"
```

---

### Task 5: Wire memories and capture into the turn and the activity glance

**Files:**
- Modify: `src/coach/transport.ts` (`CoachDeps` ~line 30, `turn` ~line 90, `onEnd` ~line 125)
- Modify: `src/coach/activity.ts` (`GlanceDeps` ~line 12, `instructions` ~line 73)
- Test: `src/coach/transport.test.ts` (append), `src/coach/activity.test.ts` (append)

**Interfaces:**
- Produces on `CoachDeps`:
  ```ts
  memories?: () => Promise<CoachMemoryRow[] | null>;
  remember?: (chatId: string, text: string, model: LanguageModel, provider: string) => void;
  ```
  and on `GlanceDeps`: `memory?: () => Promise<CoachMemoryRow[] | null>;`.

- [ ] **Step 1: Write the failing test (transport)**

Append to `src/coach/transport.test.ts`:

```ts
it("calls remember with the newest user message after the turn is saved", async () => {
  const remember = vi.fn();
  const d = deps({ remember });
  await last(await coachTurn(d, "chat-0003", [user("u1", "I've been unwell this week")]));
  await vi.waitFor(() => expect(remember).toHaveBeenCalledTimes(1));
  expect(remember).toHaveBeenCalledWith("chat-0003", "I've been unwell this week", expect.anything(), "anthropic");
});
```

- [ ] **Step 2: Run, expect failure**

Run: `npx vitest run src/coach/transport.test.ts -t "calls remember"`
Expected: FAIL — `remember` not called.

- [ ] **Step 3: Implement**

- `transport.ts`: pass `await deps.memories?.()` as the fourth argument to `coachInstructions`.
- In `onEnd`, after `deps.save(...)`, find the last user message in `all`, join its text parts, and if non-empty call `deps.remember?.(chatId, text, m.model, m.provider)`. Do not await capture.
- `activity.ts`: pass `await deps.memory?.()` as the fourth argument to `coachInstructions`. The existing cache key already includes `instructions`, so a memory edit invalidates it.
- Add an `activity.test.ts` case: with `memory: async () => [row]`, the captured `instructions` string contains `<user_memories>` and the fact text.

- [ ] **Step 4: Run, expect pass**

Run: `npx vitest run src/coach/transport.test.ts src/coach/activity.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/coach/transport.ts src/coach/activity.ts src/coach/transport.test.ts src/coach/activity.test.ts
git commit -s -m "feat(coach): pass remembered facts to the chat and activity glance"
```

---

### Task 6: Remember orchestration, storage state, and hooks

**Files:**
- Create: `src/coach/remember.ts`, `src/coach/remember.test.ts`
- Modify: `src/coach/storage.ts` (`CoachSetup` ~line 12, `EMPTY`, chat section ~line 83)
- Modify: `src/coach/session.ts`

**Interfaces:**
- Produces (`storage.ts`):
  ```ts
  // CoachSetup gains: memory: boolean   (EMPTY has memory: true)
  setMemory(on: boolean): Promise<void>;
  coachMemories(): Promise<CoachMemoryRow[]>;
  putCoachMemory(row: CoachMemoryRow): Promise<void>;
  forgetMemories(ids: string[]): Promise<void>;
  forgetAllMemories(): Promise<void>;
  export type CaptureNotice = { chatId: string; ids: string[]; text: string; at: number };
  notifyCaptured(n: CaptureNotice): void;
  clearCaptured(): void;
  subscribeCaptured(fn: () => void): () => void;
  lastCaptured(): CaptureNotice | null;
  ```
- Produces (`remember.ts`):
  ```ts
  export type RememberDeps = {
    store: Store; extract: Extract; allow: () => boolean; enabled: () => Promise<boolean>;
    today: () => string; notify: (n: CaptureNotice) => void; onError: (e: unknown) => void;
  };
  export function rememberTurn(deps: RememberDeps, chatId: string, userText: string): Promise<void>;
  /** Off means neither captured nor sent; it does not even read the rows. */
  export function memoriesWhen(on: boolean, load: () => Promise<CoachMemoryRow[]>): Promise<CoachMemoryRow[]>;
  ```
- Produces (`session.ts`):
  ```ts
  useMemories(): CoachMemoryRow[] | undefined;
  useMemoryEnabled(): boolean | undefined;
  useLastCaptured(): CaptureNotice | null;
  ```

- [ ] **Step 1: Write the failing test (`remember.test.ts`)**

```ts
import { MemoryStore } from "@/data/memory";
import { describe, expect, it, vi } from "vitest";
import { memoriesWhen, rememberTurn, type RememberDeps } from "./remember";

const base = (over: Partial<RememberDeps> = {}): RememberDeps => ({
  store: new MemoryStore(),
  extract: async () => JSON.stringify({ memories: [{ text: "Has asthma", category: "condition", durable: true }] }),
  allow: () => true,
  enabled: async () => true,
  today: () => "2026-11-29",
  notify: vi.fn(),
  onError: vi.fn(),
  ...over,
});

describe("rememberTurn", () => {
  it("does nothing when remembering is off or the guard denies", async () => {
    const off = base({ enabled: async () => false });
    await rememberTurn(off, "c", "I have asthma");
    expect(off.notify).not.toHaveBeenCalled();
    const denied = base({ allow: () => false });
    await rememberTurn(denied, "c", "I have asthma");
    expect(denied.notify).not.toHaveBeenCalled();
  });
  it("captures and notifies with the ids and first text", async () => {
    const d = base();
    await rememberTurn(d, "c", "I have asthma");
    expect(d.notify).toHaveBeenCalledWith(expect.objectContaining({ chatId: "c", ids: [expect.any(String)], text: "Has asthma" }));
  });
  it("reports a failure without throwing", async () => {
    const d = base({ extract: async () => { throw new Error("provider down"); } });
    await rememberTurn(d, "c", "I have asthma");
    expect(d.onError).toHaveBeenCalled();
    expect(d.notify).not.toHaveBeenCalled();
  });
  it("does not even read the rows when remembering is off", async () => {
    const load = vi.fn(async () => []);
    expect(await memoriesWhen(false, load)).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    expect(await memoriesWhen(true, load)).toEqual([]);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run, expect failure**

Run: `npx vitest run src/coach/remember.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

- `remember.ts`: `memoriesWhen(on, load)` returns `on ? load() : []`. `rememberTurn`: if `!deps.allow()` return; if `!(await deps.enabled())` return; `try { const out = await captureMemories(deps.store, { today: deps.today(), chatId, userText, extract: deps.extract }); if (out.ids.length) deps.notify({ chatId, ids: out.ids, text: out.first!, at: Math.floor(Date.now() / 1000) }); } catch (e) { deps.onError(e); }`.
- `storage.ts`: add `memory: boolean` to `CoachSetup`, `memory: true` to `EMPTY`, `setMemory` via `patchSetup`; CRUD wrappers using `appStore()` and `emit()` (import `forgetMemories` from `./memory` under an alias to avoid the name clash); the capture-notice module state and its listener set.
- `session.ts`:
  - `captureTurn(chatId, text, model, provider)`: `const s = await coachSetup(); if (s.memory === false) return;` then `await rememberTurn({ store: appStore(), extract: (p) => extractWith(model, p), allow: captureGuard, enabled: async () => (await coachSetup()).memory !== false, today: () => currentCtx()?.today ?? new Date().toISOString().slice(0,10), notify: notifyCaptured, onError: (e) => reportCoach("memory_extract_failed", provider, e) }, chatId, text)`.
  - `extractWith(model, prompt)` = `generateText({ model, instructions: MEMORY_INSTRUCTIONS, prompt, maxOutputTokens: 400, maxRetries: 0 }).then((r) => r.text)`.
  - `const captureGuard = rateGuard(6)` imported from `./transport`.
  - Define one helper: `const visibleMemories = async () => memoriesWhen((await coachSetup()).memory !== false, () => appStore().coachMemories())`.
  - `deviceTransport` adds `memories: visibleMemories` and `remember: (chatId, text, model, provider) => void captureTurn(chatId, text, model, provider)`, where `captureTurn` is the `rememberTurn({...})` wrapper described above.
  - `deviceActivityGlance` passes `memory: visibleMemories`.
  - `useMemories`: subscribe to `subscribe`, read `appStore().coachMemories()` in a try/catch (return `[]` before onboarding). `useMemoryEnabled` reads `useCoachSetup()?.memory`.
  - `useLastCaptured`: `useSyncExternalStore` over `subscribeCaptured` / `lastCaptured`.

- [ ] **Step 4: Run, expect pass**

Run: `npx vitest run src/coach/remember.test.ts`
Expected: PASS (3 tests). Then `pnpm typecheck`.

- [ ] **Step 5: Commit**

```bash
git add src/coach/remember.ts src/coach/remember.test.ts src/coach/storage.ts src/coach/session.ts
git commit -s -m "feat(coach): capture memories after a turn"
```

---

### Task 7: Copy, telemetry, and consent disclosure

**Files:**
- Modify: `src/i18n/locales/*/coach.json` (all eight)
- Modify: `docs/telemetry.md`

No component changes: `CoachSetup.tsx` already renders `setup.consentSend`, so only the locale value changes.

**Interfaces:**
- Produces the keys later tasks call: `memoryTitle`, `memory.*`, `settings.remember`, `settings.rememberHint`, `settings.memories`, `chat.remembered`, `chat.rememberedMore`, `chat.undo`, `chat.rememberedLabel`, and a revised `setup.consentSend`.

- [ ] **Step 1: Add the English keys**

Merge these into the existing `en/coach.json` objects (the file already has `settings` and `chat`; add keys inside them, do not add duplicate top-level objects):

```json
"memoryTitle": "What the coach remembers",
"memory": {
  "intro": "Facts you said in a chat that the coach keeps for later chats. It sends them to your provider each time it answers.",
  "empty": "Nothing yet. Say something like “I’ve been unwell this week” in a chat and it appears here.",
  "off": "Remembering is off. The coach won’t add or use anything here until you turn it back on.",
  "until": "Until {{date}}",
  "inUse": "In use",
  "add": "Add something",
  "addPlaceholder": "e.g. I take amoxicillin until 6 December",
  "editLabel": "Edit {{text}}",
  "deleteLabel": "Delete {{text}}",
  "delete": "Delete",
  "deleteAll": "Delete all memories",
  "deleteAllTitle": "Delete every memory?",
  "deleteAllBody": "The coach forgets everything it remembers about you on this phone. This can’t be undone.",
  "deleteAllConfirm": "Delete memories",
  "saved": "Saved.",
  "saveFailed": "Couldn’t save that on this phone. Try again.",
  "deleted": "Deleted.",
  "deleteFailed": "Couldn’t delete that. Try again."
},
"settings": {
  "remember": "Let the coach remember things",
  "rememberHint": "Facts you mention in a chat are kept on this phone and used in later chats. Turn this off to stop adding and using them.",
  "memories": "What the coach remembers",
  "turnOffBody": "Your key is removed, the coach asks for consent again, and everything it remembers about you is deleted. Your chats stay until you delete them."
},
"chat": {
  "remembered": "Remembered: {{text}}",
  "rememberedMore": " (+{{count}})",
  "undo": "Undo",
  "rememberedLabel": "Remembered {{text}}. Undo."
}
```

And change `setup.consentSend` to: `"To answer, the coach sends your questions, the Pulse numbers it looks up (scores, vitals, workouts, journal behaviours) and anything you’ve asked it to remember to the AI provider you choose next, straight from this phone, with your own key. Nothing identifies you."`

- [ ] **Step 2: Translate into the other seven locales**

Mirror the keys in `de`, `fr`, `es`, `it`, `pt-BR`, `ru`, `pl`. Keep glossary terms (Pulse, Coach, Recovery, etc.) and placeholders (`{{date}}`, `{{count}}`, `{{text}}`) exactly. No English sentences may remain.

- [ ] **Step 3: Run the i18n test, expect pass**

Run: `npx vitest run src/i18n/i18n.test.ts`
Expected: PASS. If it reports a missing/extra key or leftover English, fix the locale file it names.

- [ ] **Step 4: Document the telemetry code**

In `docs/telemetry.md`, under the coach events, add: `coach.memory_extract_failed` — tags `provider` (provider kind) and `status` (HTTP status or 0). State that memory text is never sent.

- [ ] **Step 5: Commit**

```bash
git add src/i18n/locales docs/telemetry.md
git commit -s -m "feat(coach): memory copy, consent disclosure and telemetry"
```

---

### Task 8: Memory screen and route

**Files:**
- Create: `src/screens/coach/MemoryScreen.tsx`, `app/coach/memory.tsx`
- Modify: nothing else

**Interfaces:**
- Consumes: `useMemories`, `useMemoryEnabled`, `useCoachSetup` from `@/coach/session`; `putCoachMemory`, `forgetMemories`, `forgetAllMemories`, `setMemory` from `@/coach/storage`; `generateId` from `ai`.

- [ ] **Step 1: Build the screen**

`app/coach/memory.tsx`:
```tsx
import { MemoryScreen } from "@/screens/coach/MemoryScreen";
export default MemoryScreen;
```

`MemoryScreen.tsx`: imports `useMemories`, `useMemoryEnabled` (`@/coach/session`), `setMemory`, `putCoachMemory`, `forgetMemories`, `forgetAllMemories` (`@/coach/storage`), `selectedMemories` (`@/coach/memory`), `queryCtx` (`@/state/app`), `generateId` (`ai`). `DetailShell` titled `t("memoryTitle")`, `backHref="/coach/settings"`. Body:
- When `useMemoryEnabled()` is false, show `t("memory.off")` above the list.
- A `SwitchRow` bound to `setMemory` (label `settings.remember`, hint `settings.rememberHint`).
- `useMemories()` grouped by category in rank order (condition/medication/injury, goal, preference, other); each row shows the text and, when `expiresDay` is set, `t("memory.until", { date: expiresDay })`; mark rows included in the current injection with `t("memory.inUse")` (compute `selectedMemories(rows, queryCtx().today)` and check id membership, so a fact dropped by the cap is visibly not in use).
- Per row: edit (a `TextField` with save on blur, writing the same row with `updatedAt` now), delete (`t("memory.deleteLabel")` + `ConfirmDialog`).
- `t("memory.add")` opens the same editor with a new `generateId()` id, default category `other`, `sourceDay` = today from `queryCtx()`, `status: "active"`.
- `t("memory.deleteAll")` with `ConfirmDialog` using the `deleteAll*` keys, calling `forgetAllMemories()`.
- Empty state `t("memory.empty")`.
- Failures: `toast.error(t("memory.saveFailed"))` / `t("memory.deleteFailed")`; successes `t("memory.saved")` / `t("memory.deleted")`.

- [ ] **Step 2: Verify**

Run: `pnpm typecheck && npx vitest run src/i18n/i18n.test.ts`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/screens/coach/MemoryScreen.tsx app/coach/memory.tsx
git commit -s -m "feat(coach): a screen for what the coach remembers"
```

---

### Task 9: Coach settings switch, link, and Turn-off wipe

**Files:**
- Modify: `src/screens/coach/CoachSettings.tsx`

**Interfaces:**
- Consumes: `setMemory`, `forgetAllMemories` from `@/coach/storage`; `push` from `@/ui/navigate`.

- [ ] **Step 1: Add the controls**

- Below the provider group, add a `SwitchRow` for `settings.remember` / `settings.rememberHint` bound to `setup.memory` and `setMemory`.
- Add a `SmallButton` or `LinkList` row labelled `settings.memories` that `push("/coach/memory")`.
- In the `off` dialog action, after `setConsent(false)`, call `forgetAllMemories()`. The `turnOffBody` copy already promises it (Task 7).

- [ ] **Step 2: Verify**

Run: `pnpm typecheck && pnpm lint`
Expected: PASS (no errors).

- [ ] **Step 3: Commit**

```bash
git add src/screens/coach/CoachSettings.tsx
git commit -s -m "feat(coach): memory switch and review link in settings"
```

---

### Task 10: In-chat Undo bar

**Files:**
- Modify: `src/screens/coach/Coach.tsx`

**Interfaces:**
- Consumes: `useLastCaptured` from `@/coach/session`; `clearCaptured`, `forgetMemories` from `@/coach/storage`.

- [ ] **Step 1: Add the bar**

Inside `Coach`, read `const captured = useLastCaptured();`. When `captured?.chatId === id`, render a row above the composer:
```
Remembered: <text> (+N)   [Undo]
```
(labels `chat.remembered`, `chat.rememberedMore`, `chat.undo`; accessibility label `chat.rememberedLabel`). `Undo` calls `void forgetMemories(captured.ids).then(clearCaptured)`; a dismiss `Press` also calls `clearCaptured`. Style it with the existing `Press`/`Text`/`Icon` kit; no `toast` change.

- [ ] **Step 2: Verify**

Run: `pnpm typecheck && pnpm lint`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/screens/coach/Coach.tsx
git commit -s -m "feat(coach): undo a remembered fact from the chat"
```

---

### Task 11: Whole-feature verification

**Files:** none (verification only)

- [ ] **Step 1: Run the project checks with the environment variable cleared**

```powershell
Remove-Item Env:\ANTHROPIC_BASE_URL -ErrorAction SilentlyContinue
pnpm typecheck; pnpm lint; pnpm test
```

Expected: typecheck 0, lint 0 errors (warnings allowed), tests all pass except the two pre-existing Windows-only script tests (`scripts/renderSafety.test.ts`, `scripts/widgets.test.ts`), which are unrelated to this change. If any coach/data test fails, fix it before continuing.

- [ ] **Step 2: Bundle check**

Run: `npx expo export --platform android --output-dir "$env:COMMANDCODE_SCRATCHPAD\bundle-check"`, then delete the output directory.
Expected: Metro builds the Android bundle with no unresolved import.

- [ ] **Step 3: Owner verification on the phone (human step, not run by a subagent)**

Open a new chat, say "I've been unwell this week", confirm the Undo bar appears; start another chat and confirm the coach references it; toggle remembering off and confirm a new chat does not; open Settings › Coach › What the coach remembers and edit/delete a row.

- [ ] **Step 4: Update `docs/learning.md`**

Add one short section: how capture is fire-and-forget and why it uses a separate rate budget.

- [ ] **Step 5: Commit**

```bash
git add docs/learning.md
git commit -s -m "docs: note how the coach remembers facts"
```
