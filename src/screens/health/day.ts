// The day-aware screens' loader: the web's `pageDay` (pulse (app)/_lib/day.ts) as a hook. The day is the route's `d`
// (the date switcher writes it); the query runs with the day resolved against the context's today, and the screen
// gets `today` and the time zone back so links and clock times use the person's zone, not the device's.
import { useLocalSearchParams } from "expo-router";
import { parseDay } from "@/lib/url";
import { type QueryCtx, todayOf } from "@/queries/common";
import { useScreen, type ScreenKey } from "../useScreen";

export type DayView<T> = { d: string; today: string; timeZone: string; vm: T };

/** A day-aware screen's query and key for the route's `d`; the tap that opens the page loads them (src/screens/routes.ts). */
export const dayScreen = <T,>(id: string, get: (day: string, ctx: QueryCtx) => Promise<T>, raw: string | undefined) => ({
  query: async (ctx: QueryCtx): Promise<DayView<T>> => {
    const today = todayOf(ctx);
    const { d } = parseDay(raw, today);
    return { d, today, timeZone: ctx.timeZone, vm: await get(d, ctx) };
  },
  key: [id, raw] as ScreenKey,
});

export function useDayScreen<T>(id: string, get: (day: string, ctx: QueryCtx) => Promise<T>) {
  const { d: raw } = useLocalSearchParams<{ d?: string }>();
  const { query, key } = dayScreen(id, get, raw);
  return useScreen(query, key);
}
