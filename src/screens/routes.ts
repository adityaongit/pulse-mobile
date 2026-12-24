// What each screen reads, by route: the table that lets a link load its destination before the screen exists. Every
// entry uses the screen's own exported query and key, so the table and the screen cannot drift apart. A route that is
// not listed still works: its screen reads when it mounts, behind its skeleton.
import { matchRoute, type RouteMatch } from "@/lib/route";
import { parseOffset, parseTrendRange } from "@/lib/trend";
import { parseDay } from "@/lib/url";
import { getEnergy } from "@/queries/energyExtras";
import { getHealthspan, getHeartRate, getMonitor, getStress } from "@/queries/health";
import { isDetailKey } from "@/queries/metric";
import { parseTrendMetric } from "@/queries/trends";
import { isTrendViewKey } from "@/queries/trendView";
import { queryCtx } from "@/state/app";
import { activitiesDays, activitiesKey, activitiesQuery } from "./activity/ActivitiesScreen";
import { activityKey, activityQuery } from "./activity/ActivityScreen";
import { dayScreen } from "./health/day";
import { FITNESS_KEY, fitnessQuery } from "./health/FitnessScreen";
import { HEALTH_KEY, healthQuery } from "./health/HealthScreen";
import { homeKey, homeQuery } from "./home/HomeScreen";
import { journalKey, journalQuery } from "./journal/query";
import { metricKey, metricQuery } from "./metric/MetricScreen";
import { recoveryKey, recoveryQuery } from "./recovery/RecoveryScreen";
import { sleepKey, sleepQuery } from "./sleep/SleepScreen";
import { strainKey, strainQuery } from "./strain/StrainScreen";
import { trendsKey, trendsQuery } from "./trends/TrendsScreen";
import { trendViewKey, trendViewQuery } from "./trends/TrendViewScreen";
import { prefetch, type Preload } from "./useScreen";

type Route = RouteMatch & { today: string };
/** The selected day as the screens' `useSelectedDay` reads it: the route's `d`, else today. */
const day = (r: Route) => parseDay(r.q("d"), r.today).d;

const ROUTES: Record<string, (r: Route) => Preload[]> = {
  "/": (r) => [{ query: homeQuery(day(r)), key: homeKey(day(r)) }],
  "/health": () => [{ query: healthQuery, key: HEALTH_KEY }],
  "/journal": (r) => [{ query: journalQuery(r.q("d")), key: journalKey(r.q("d")) }],
  "/sleep": (r) => [{ query: sleepQuery(day(r)), key: sleepKey(day(r)) }],
  "/recovery": (r) => [{ query: recoveryQuery(r.q("d")), key: recoveryKey(r.q("d")) }],
  "/strain": (r) => [{ query: strainQuery(r.q("d")), key: strainKey(r.q("d")) }],
  "/health/monitor": (r) => [dayScreen("monitor", getMonitor, r.q("d")), dayScreen("heartRate", getHeartRate, r.q("d"))],
  "/health/stress": (r) => [dayScreen("stress", getStress, r.q("d"))],
  "/health/energy": (r) => [dayScreen("energy", getEnergy, r.q("d"))],
  "/health/healthspan": (r) => [dayScreen("healthspan", getHealthspan, r.q("d"))],
  "/health/fitness": () => [{ query: fitnessQuery, key: FITNESS_KEY }],
  "/metric/[key]": (r) => (isDetailKey(r.path.key) ? [{ query: metricQuery(r.path.key, day(r)), key: metricKey(r.path.key, day(r)) }] : []),
  "/trend/[key]": (r) => {
    const { key } = r.path;
    if (!isTrendViewKey(key)) return [];
    const [range, offset] = [parseTrendRange(r.q("r")), parseOffset(r.q("p"))];
    return [{ query: trendViewQuery(key, day(r), range, offset), key: trendViewKey(key, day(r), range, offset) }];
  },
  "/trends": (r) => {
    const { key } = parseTrendMetric(r.q("metric"));
    return [{ query: trendsQuery(key), key: trendsKey(key) }];
  },
  "/activities": (r) => {
    const days = activitiesDays(r.q("days"));
    return [{ query: activitiesQuery(days), key: activitiesKey(days) }];
  },
  "/activity/[id]": (r) => [{ query: activityQuery(r.path.id), key: activityKey(r.path.id) }],
};
const PATTERNS = Object.keys(ROUTES);

/** What the screen at `href` reads, or nothing for a route the table does not list. */
export function routeLoads(href: string, today: string): Preload[] {
  const match = matchRoute(PATTERNS, href);
  return match ? ROUTES[match.pattern]({ ...match, today }) : [];
}

/**
 * Reads what the screen at `href` shows, so it opens with its content instead of a skeleton; resolves when the reads
 * have settled. A result in memory and fresh is kept and a read under way is joined, so asking twice costs nothing.
 * Never rejects: before onboarding there is nothing to read, and a failed read is the screen's to report.
 */
export async function loadHref(href: string): Promise<void> {
  try {
    await Promise.all(routeLoads(href, queryCtx().today).map(({ query, key }) => prefetch(query, key).catch(() => {})));
  } catch {
    // No profile yet, or a malformed href: the screen reads for itself.
  }
}

/** loadHref without the wait: what a link calls when it is pressed down and again when it navigates (src/ui/navigate.ts). */
export const warmHref = (href: string) => void loadHref(href);
