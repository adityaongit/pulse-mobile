import { parseDay } from "@/lib/url";
import { type QueryCtx, todayOf } from "@/queries/common";
import { getJournal } from "@/queries/journal";
import { getDayLog } from "@/queries/journalExtras";

/** The Journal tab's query and key, by the route's `d` (none or empty: today); Home prefetches them. */
export const journalQuery = (raw?: string) => async (ctx: QueryCtx) => {
  const day = parseDay(raw, todayOf(ctx)).d;
  const [vm, log] = await Promise.all([getJournal(day, ctx), getDayLog(day, ctx)]);
  return { vm, log };
};
export const journalKey = (raw?: string) => ["journal", raw || null] as const;
