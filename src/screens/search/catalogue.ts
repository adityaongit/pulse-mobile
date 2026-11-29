// Every destination global search can open (spec §7 Search): the dashboard's metrics, the screens, the settings and the
// help pages. Built from the existing catalogues; names are i18n getters, so a row follows a language change.
import { i18n } from "@/i18n/config";
import { DASHBOARD_METRICS, type DashboardKey } from "@/lib/dashboard";
import type { SearchEntry } from "@/lib/search";
import { metricHref, trendHref } from "@/lib/url";
import { SCORE_DOCS } from "@/screens/more/howItWorksContent";

/** Result headings, in the order they are listed. */
export const SEARCH_GROUPS = ["scores", "sleep", "vitals", "activity", "body", "nutrition", "tools", "settings", "help"] as const;
export type SearchGroup = (typeof SEARCH_GROUPS)[number];

export type CatalogueEntry = SearchEntry & { group: SearchGroup; /** A STAT_ICON key, where the entry has one. */ icon?: string };

/** Language-neutral abbreviations; the words of each language are in `search:alias.<id>`. */
const CODE_ALIASES: Record<string, string[]> = {
  hrv: ["hrv"],
  rhr: ["rhr"],
  vo2max: ["vo2"],
  spo2: ["spo2"],
  bp: ["bp"],
  heartRate: ["hr"],
  azm: ["azm"],
  calories: ["kcal"],
};

const split = (s: string) => s.split(",").map((w) => w.trim()).filter(Boolean);
const tr = (key: string, lng?: string) => i18n.t(key as never, lng ? { lng } : undefined) as string;

/** The screens that read `?d=` (useSelectedDay, useDayScreen): their link carries the selected day. */
const DAY_PATHS = ["/recovery", "/strain", "/sleep", "/journal", "/weekly-plan", "/health/energy", "/health/healthspan", "/health/heart-rate", "/health/monitor", "/health/stress"];
const readsDay = (href: string) => {
  const path = href.split(/[?#]/)[0];
  return DAY_PATHS.includes(path) || path.startsWith("/metric/") || path.startsWith("/trend/");
};

function entry(id: string, labelKey: string, group: SearchGroup, href: string, icon?: string): CatalogueEntry {
  return {
    id,
    group,
    href,
    day: readsDay(href),
    icon,
    get label() {
      return tr(labelKey);
    },
    get en() {
      return tr(labelKey, "en");
    },
    get aliases() {
      const key = `search:alias.${id}`;
      return [...(CODE_ALIASES[id] ?? []), ...split(i18n.t(key as never, { defaultValue: "" }) as string), ...split(i18n.t(key as never, { lng: "en", defaultValue: "" }) as string)];
    },
  };
}

// Each dashboard row's screen, as Home's rows open it (statSpecs in src/queries/homeExtras.ts): a Trend View for the
// scored rows, the metric screen for the rest, and these exceptions.
const TREND_ROWS = new Set<string>(["consistency", "hours", "restorative", "strain", "zones13", "zones45", "strength"]);
const ROW_HREF: Partial<Record<DashboardKey, string>> = {
  sleep: "/sleep",
  debt: "/sleep",
  stress: "/health/stress",
  zones_all: "/strain",
  vo2max: "/health/fitness",
  lean_mass: metricHref("weight"),
};
/** Rows a page entry already covers (Recovery) or that open the same Trend View as another row. */
const SKIP_ROWS = new Set<string>(["recovery", "restorative_pct"]);
/** The dashboard's "Recovery & sleep" rows sorted into Scores, Sleep and Vitals. */
const ROW_GROUP: Partial<Record<DashboardKey, SearchGroup>> = {
  hrv: "vitals",
  rhr: "vitals",
  sleep: "sleep",
  consistency: "sleep",
  hours: "sleep",
  restorative: "sleep",
  debt: "sleep",
  stress: "scores",
  strain: "scores",
};

const metrics = DASHBOARD_METRICS.filter((m) => !SKIP_ROWS.has(m.key)).map((m) =>
  entry(
    m.key,
    `metrics:label.${m.key}`,
    ROW_GROUP[m.key] ?? (m.group as SearchGroup),
    ROW_HREF[m.key] ?? (TREND_ROWS.has(m.key) ? trendHref(m.key) : metricHref(m.key)),
    m.key,
  ),
);

const more = [
  entry("bp", "health:title.bloodPressure", "vitals", metricHref("bp")),
  // Trend Views with no dashboard row.
  entry("efficiency", "trends:viewLabel.efficiency", "sleep", trendHref("efficiency"), "efficiency"),
  entry("time_in_bed", "trends:viewLabel.time_in_bed", "sleep", trendHref("time_in_bed"), "time_in_bed"),
  entry("hours_need", "trends:viewLabel.hours_need", "sleep", trendHref("hours_need"), "hours_need"),
];

const pages = [
  entry("recovery", "recovery:title", "scores", "/recovery", "recovery"),
  entry("strainPage", "strain:screen.title", "scores", "/strain", "strain"),
  entry("energy", "home:section.energyBank", "scores", "/health/energy"),
  entry("healthspan", "search:title.healthspan", "scores", "/health/healthspan"),
  entry("monitor", "home:monitor.title", "scores", "/health/monitor"),
  entry("heartRate", "health:title.heartRate", "vitals", "/health/heart-rate", "avg_hr"),
  entry("ecg", "health:title.ecgReading", "vitals", "/ecg"),
  entry("fitness", "health:title.fitness", "activity", "/health/fitness"),
  entry("activities", "strain:activities.title", "activity", "/activities"),
  entry("weeklyPlan", "goals:plan.title", "activity", "/weekly-plan"),
  entry("nutrition", "nutrition:title", "nutrition", "/nutrition"),
  entry("journal", "ui:tabs.journal", "tools", "/journal"),
  entry("insights", "journal:insights.title", "tools", "/journal/insights"),
  entry("trends", "trends:screenTitle", "tools", "/trends"),
  entry("reports", "reports:title", "tools", "/reports"),
  entry("coach", "coach:title", "tools", "/coach"),
  entry("breathe", "more:breathe.title", "tools", "/breathe"),
  entry("editHome", "home:layout.title", "tools", "/edit-home"),
];

// More's Settings rows (settingsRows in src/screens/more/MoreScreen.tsx), plus the Notifications section.
const settings = [
  entry("profile", "more:row.profile", "settings", "/settings?s=profile"),
  entry("source", "more:row.dataSource", "settings", "/settings?s=source"),
  entry("app", "more:row.app", "settings", "/settings?s=app"),
  entry("live", "more:row.liveHeartRate", "settings", "/settings?s=live"),
  entry("notifications", "settings:section.notifications", "settings", "/settings?s=notifications"),
  entry("goals", "more:row.goals", "settings", "/settings?s=goals"),
  entry("behaviours", "more:row.behaviours", "settings", "/more/behaviours"),
  entry("coachSettings", "more:row.coachSettings", "settings", "/coach/settings"),
  entry("data", "more:row.yourData", "settings", "/more/data"),
];

/** "pulse-age" → "pulseAge", the doc's key group in the howItWorks namespace. */
const camel = (slug: string) => slug.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
const help = [
  entry("howItWorks", "more:row.howPulseWorks", "help", "/more/how-it-works"),
  ...SCORE_DOCS.map((d) => entry(`how-${d.slug}`, `howItWorks:${camel(d.slug)}.name`, "help", `/more/how-it-works/${d.slug}`)),
];

/** Every destination, in tie order: metrics, then pages, then settings, then help. */
export const CATALOGUE: CatalogueEntry[] = [...metrics, ...more, ...pages, ...settings, ...help];

export const BY_ID = new Map(CATALOGUE.map((e) => [e.id, e]));

/** Shown before anything is typed. */
export const SUGGESTED = ["recovery", "sleep", "strainPage", "hrv", "rhr", "vo2max", "energy", "stress"];
