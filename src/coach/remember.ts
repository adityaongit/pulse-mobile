// The coach's memory orchestration, lifted out of session.ts so it can be tested without the phone: decide whether a
// turn is eligible (rate guard and setup switch), extract facts, write them, and notify the hooks of the capture. Off
// means neither captured nor sent; it does not even read the rows. Failures stay here: `rememberTurn` reports and never
// throws, so the chat's fire-and-forget call can swallow rejections safely.
import type { CoachMemoryRow, Store } from "@/data/store";
import { captureMemories, type Extract } from "./memory";
import type { CaptureNotice } from "./storage";

export type RememberDeps = {
  store: Store;
  extract: Extract;
  /** The capture rate guard (its own, never the chat's `allowRequest`). */
  allow: () => boolean;
  /** The memory switch: false stops capture. */
  enabled: () => Promise<boolean>;
  /** True when a wipe landed after this turn sampled the store; the capture is then dropped. */
  isStale?: () => boolean;
  today: () => string;
  notify: (n: CaptureNotice) => void;
  onError: (e: unknown) => void;
};

export async function rememberTurn(deps: RememberDeps, chatId: string, userText: string): Promise<void> {
  if (!deps.allow()) return;
  if (!(await deps.enabled())) return;
  try {
    const out = await captureMemories(deps.store, {
      today: deps.today(),
      chatId,
      userText,
      extract: deps.extract,
      isStale: deps.isStale,
    });
    if (out.ids.length) deps.notify({ chatId, ids: out.ids, text: out.first!, at: Math.floor(Date.now() / 1000) });
  } catch (e) {
    deps.onError(e);
  }
}

/** Off means neither captured nor sent; it does not even read the rows. */
export async function memoriesWhen(on: boolean, load: () => Promise<CoachMemoryRow[]>): Promise<CoachMemoryRow[]> {
  return on ? load() : [];
}
