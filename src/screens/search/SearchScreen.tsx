// Global search `/search?d=` (spec §7 Search): one field over every metric, screen, setting and help page. Before
// typing, Recent and Suggested; while typing, the matches grouped by kind, the best group first. Enter opens the top
// match. The query stays on this screen: it is never stored, logged or reported.
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import {
  Activity,
  BatteryCharging,
  Bell,
  Bluetooth,
  BookOpen,
  BotMessageSquare,
  CalendarCheck,
  CalendarRange,
  ChartLine,
  ChevronRight,
  CircleGauge,
  Database,
  Dumbbell,
  Footprints,
  HeartPulse,
  LayoutGrid,
  Lightbulb,
  ListChecks,
  Moon,
  NotebookPen,
  Palette,
  PersonStanding,
  Plug,
  Search,
  SlidersHorizontal,
  Sprout,
  Stethoscope,
  Target,
  UserRound,
  Utensils,
  Wind,
  Wrench,
  type LucideIcon,
} from "lucide-react-native";
import { addRecent, recentSearches } from "@/actions/search";
import { searchEntries } from "@/lib/search";
import { dayHref, parseDay } from "@/lib/url";
import { STAT_ICON } from "@/screens/_lib/view";
import { TextField } from "@/screens/settings/controls";
import { CARD_CLASS, CardFill, useCardStyle } from "@/ui/Card";
import { cn } from "@/ui/cn";
import { Icon } from "@/ui/Icon";
import { isTabRoot, openLink, push } from "@/ui/navigate";
import { Press } from "@/ui/Press";
import { GROUP_LABEL } from "@/ui/shells/LinkList";
import { useShellCalendar } from "@/ui/shells/ShellStatus";
import { TaskPage } from "@/ui/shells/TaskPage";
import { Text } from "@/ui/Text";
import { BY_ID, CATALOGUE, SUGGESTED, type CatalogueEntry, type SearchGroup } from "./catalogue";

/** Screens and settings with their own icon (More's, where it lists them); metrics use STAT_ICON. */
const ICON: Record<string, LucideIcon> = {
  energy: BatteryCharging,
  healthspan: Sprout,
  monitor: Stethoscope,
  ecg: Activity,
  activities: Dumbbell,
  weeklyPlan: CalendarCheck,
  nutrition: Utensils,
  journal: NotebookPen,
  insights: Lightbulb,
  trends: ChartLine,
  reports: CalendarRange,
  coach: BotMessageSquare,
  breathe: Wind,
  editHome: LayoutGrid,
  profile: UserRound,
  source: Plug,
  app: Palette,
  live: Bluetooth,
  notifications: Bell,
  goals: Target,
  behaviours: ListChecks,
  coachSettings: SlidersHorizontal,
  data: Database,
};
const GROUP_ICON: Record<SearchGroup, LucideIcon> = {
  scores: CircleGauge,
  sleep: Moon,
  vitals: HeartPulse,
  activity: Footprints,
  body: PersonStanding,
  nutrition: Utensils,
  tools: Wrench,
  settings: SlidersHorizontal,
  help: BookOpen,
};
const iconOf = (e: CatalogueEntry): LucideIcon => ICON[e.id] ?? (e.icon ? STAT_ICON[e.icon] : undefined) ?? GROUP_ICON[e.group];

/** A LinkList row (src/ui/shells/LinkList.tsx): a 56 px card with an icon, the caps name and a chevron. */
function SearchRow({ entry, onPress }: { entry: CatalogueEntry; onPress: () => void }) {
  const shadow = useCardStyle();
  return (
    <Press activeScale={0.96} accessibilityRole="link" onPress={onPress} className={cn(CARD_CLASS, "min-h-14 flex-row items-center gap-3 px-4 py-2")} style={shadow}>
      <CardFill />
      <Icon icon={iconOf(entry)} size={22} tone="foreground-secondary" strokeWidth={1.5} />
      <Text className="min-w-0 flex-1 text-xs font-bold uppercase leading-4 tracking-[0.1em]">{entry.label}</Text>
      <Icon icon={ChevronRight} size={20} tone="muted-foreground" />
    </Press>
  );
}

function Section({ title, entries, open }: { title: string; entries: CatalogueEntry[]; open: (e: CatalogueEntry) => void }) {
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className={GROUP_LABEL}>
        {title}
      </Text>
      <View className="gap-2">
        {entries.map((e) => (
          <SearchRow key={e.id} entry={e} onPress={() => open(e)} />
        ))}
      </View>
    </View>
  );
}

const entriesOf = (ids: string[]) => ids.flatMap((id) => BY_ID.get(id) ?? []);

export function SearchScreen() {
  const { t } = useTranslation("search");
  const { today } = useShellCalendar();
  const { d: raw } = useLocalSearchParams<{ d?: string }>();
  const { d } = parseDay(raw, today);
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    void recentSearches().then(setRecent);
  }, []);

  const results = useMemo(() => searchEntries(CATALOGUE, query), [query]);
  // Groups in the order of their best match, so the first row is the one Enter opens.
  const groups = useMemo(() => {
    const by = new Map<SearchGroup, CatalogueEntry[]>();
    for (const e of results) by.set(e.group, [...(by.get(e.group) ?? []), e]);
    return [...by];
  }, [results]);

  const open = (e: CatalogueEntry) => {
    void addRecent(e.id).then(setRecent);
    const href = e.day ? dayHref(e.href, d, today) : e.href;
    // A tab (the Journal) is reached by closing what is stacked over the tabs, not by pushing a second copy.
    if (isTabRoot(href)) openLink(href);
    else push(href);
  };
  const typed = query.trim() !== "";
  const recentEntries = entriesOf(recent);

  return (
    <TaskPage title={t("title.search")}>
      <TextField
        variant="search"
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        returnKeyType="search"
        accessibilityLabel={t("fieldLabel")}
        placeholder={t("placeholder")}
        value={query}
        onChangeText={setQuery}
        onSubmitEditing={() => results[0] && open(results[0])}
        left={
          <View className="w-11 justify-center pl-3.5" pointerEvents="none">
            <Icon icon={Search} size={20} tone="muted-foreground" strokeWidth={1.75} />
          </View>
        }
      />
      {typed && (
        <Text accessibilityLiveRegion="polite" className="absolute h-px w-px opacity-0">
          {t("resultCount", { count: results.length })}
        </Text>
      )}
      <View className="mt-6 w-full gap-6">
        {!typed ? (
          <>
            {recentEntries.length > 0 && <Section title={t("recent")} entries={recentEntries} open={open} />}
            <Section title={t("suggested")} entries={entriesOf(SUGGESTED)} open={open} />
          </>
        ) : results.length === 0 ? (
          <Text className="mt-10 text-center text-[15px] leading-[22px] text-muted-foreground">{t("noMatch", { query: query.trim() })}</Text>
        ) : (
          groups.map(([group, entries]) => <Section key={group} title={t(`group.${group}`)} entries={entries} open={open} />)
        )}
      </View>
    </TaskPage>
  );
}
