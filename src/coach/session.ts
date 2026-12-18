import * as React from "react";
import { generateText, type LanguageModel } from "ai";
import type { CoachMemoryRow } from "@/data/store";
import type { QueryCtx } from "@/queries/ctx";
import { appStore, queryCtx } from "@/state/app";
import { deviceFetch } from "./net";
import { coachReady, modelFor } from "./providers";
import { MEMORY_INSTRUCTIONS } from "./memory";
import { memoriesWhen, rememberTurn } from "./remember";
import { apiKey, chatCount, coachSetup, lastCaptured, loadChat, memoriesChanged, memoryEpochNow, notifyCaptured, saveChat, subscribe, subscribeCaptured, type CaptureNotice, type CoachSetup } from "./storage";
import { CoachTransport, rateGuard, reportCoach, type CoachModel } from "./transport";
import { testKey, type ProviderInput } from "./validate";
import { createActivityGlance, type CoachActivity } from "./activity";

/** The model for a turn: consent, a provider and model, and a key the keystore can read; else null. */
export async function deviceModel(): Promise<CoachModel | null> {
  const s = await coachSetup();
  if (!coachReady(s) || !s.provider || !s.model) return null;
  const model = modelFor({ provider: s.provider, model: s.model, apiKey: await apiKey(), baseUrl: s.baseUrl }, deviceFetch);
  return model ? { model, provider: s.provider, instructions: s.instructions, cacheKey: JSON.stringify([s.provider, s.model, s.baseUrl, s.last4]) } : null;
}

/** The person's query context as of now; null before onboarding. */
function currentCtx(): QueryCtx | null {
  try {
    return queryCtx();
  } catch {
    return null;
  }
}

/** The capture rate guard: its own budget, never the chat's `allowRequest`. */
const captureGuard = rateGuard(6);

/** One extraction request; no retries, so a capture cannot outlive the turn. */
const extractWith = (model: LanguageModel, prompt: string) =>
  generateText({ model, instructions: MEMORY_INSTRUCTIONS, prompt, maxOutputTokens: 400, maxRetries: 0 }).then((r) => r.text);

/**
 * Captures facts from the turn's newest user message. Rejections are swallowed by `remember` below; telemetry for a
 * failed extraction stays inside `rememberTurn`'s `onError`, so nothing here can become an unhandled rejection.
 */
async function captureTurn(chatId: string, text: string, model: LanguageModel, provider: string): Promise<void> {
  const s = await coachSetup();
  if (s.memory === false) return;
  // Sampled before the request: a wipe that lands while it runs makes this capture stale and drops it.
  const epoch = memoryEpochNow();
  await rememberTurn({
    store: appStore(),
    extract: (p) => extractWith(model, p),
    allow: captureGuard,
    enabled: async () => (await coachSetup()).memory !== false,
    isStale: () => memoryEpochNow() !== epoch,
    today: () => currentCtx()?.today ?? new Date().toISOString().slice(0, 10),
    notify: (notice) => {
      notifyCaptured(notice);
      memoriesChanged();
    },
    onError: (e) => reportCoach("memory_extract_failed", provider, e),
  }, chatId, text);
}

/** The remembered facts for a turn or glance: `[]` when the switch is off, without reading the rows. */
const visibleMemories = async () => memoriesWhen((await coachSetup()).memory !== false, () => appStore().coachMemories());

/** useChat's transport for this person's chats. The context is read when each turn starts, as of that moment. */
export function deviceTransport(): CoachTransport {
  return new CoachTransport({
    ctx: currentCtx,
    model: deviceModel,
    load: loadChat,
    save: saveChat,
    memories: visibleMemories,
    remember: (chatId, text, model, provider) => void captureTurn(chatId, text, model, provider).catch(() => {}),
    onSaveError: (e) => console.warn(`[coach] saving the chat failed: ${e instanceof Error ? e.name : "error"}`),
  });
}

const activityGlance = createActivityGlance();
export const deviceActivityGlance = (activity: CoachActivity) => activityGlance({ ctx: currentCtx, model: deviceModel, memory: visibleMemories }, activity);

/** The tiny test request, from the phone. */
export const testDeviceKey = (input: ProviderInput) => testKey(input, deviceFetch);

/** The setup (never the key), refreshed on every change; undefined while it loads. */
export function useCoachSetup(): CoachSetup | undefined {
  const [setup, setSetup] = React.useState<CoachSetup>();
  React.useEffect(() => {
    let live = true;
    const read = () => void coachSetup().then((s) => live && setSetup(s));
    read();
    const off = subscribe(read);
    return () => {
      live = false;
      off();
    };
  }, []);
  return setup;
}

/** Whether a provider key is saved: the phone's "has coach access" (the tab bar's round button opens the coach). */
export function useHasCoachKey(): boolean {
  const s = useCoachSetup();
  return coachReady(s);
}

/** How many chats are saved, refreshed on every change. */
export function useChatCount(): number | undefined {
  const [n, setN] = React.useState<number>();
  React.useEffect(() => {
    let live = true;
    const read = () => void chatCount().then((c) => live && setN(c), () => live && setN(0));
    read();
    const off = subscribe(read);
    return () => {
      live = false;
      off();
    };
  }, []);
  return n;
}

/** The remembered facts, refreshed on every change; `[]` before the store is open (before onboarding). */
export function useMemories(): CoachMemoryRow[] | undefined {
  const [rows, setRows] = React.useState<CoachMemoryRow[]>();
  React.useEffect(() => {
    let live = true;
    const read = () => {
      try {
        void appStore().coachMemories().then((r) => live && setRows(r), () => live && setRows([]));
      } catch {
        if (live) setRows([]);
      }
    };
    read();
    const off = subscribe(read);
    return () => {
      live = false;
      off();
    };
  }, []);
  return rows;
}

/** Whether the coach may remember facts; undefined while the setup loads. */
export function useMemoryEnabled(): boolean | undefined {
  return useCoachSetup()?.memory;
}

/** The latest capture notice, so the screen can show "Saved a memory". */
export function useLastCaptured(): CaptureNotice | null {
  return React.useSyncExternalStore(subscribeCaptured, lastCaptured);
}
