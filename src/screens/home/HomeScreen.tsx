import { cloneElement, Fragment, isValidElement, useCallback, useMemo, useState, type ReactNode } from "react";
import { View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Trans, useTranslation } from "react-i18next";
import { i18n } from "@/i18n/config";
import { STRESS_WORD } from "@/lib/bands";
import { CalendarRange, Check, ChevronRight, CircleAlert, Info, Lightbulb, Maximize2, Moon, Pencil, Sun, TriangleAlert } from "lucide-react-native";
import { isDashboardKey } from "@/lib/dashboard";
import { dashboardChoice } from "@/actions/dashboard";
import { homeLayout } from "@/actions/homeLayout";
import type { HomeLayout, HomeModule } from "@/lib/homeLayout";
import type { QueryCtx } from "@/queries/ctx";
import { addDays } from "@/lib/time";
import { clock, DAY, formatDay, formatValue, rangeLabel } from "@/lib/format";
import { activityHref, dayHref, napHref, stepDay } from "@/lib/url";
import { getHome } from "@/queries/home";
import { dashboardKeys, getHomeDashboard, type HomeDashboard } from "@/queries/homeExtras";
import type { HomeVM, KeyStat, StressLevel } from "@/queries/types";
import { Wordmark } from "@/ui/brand";
import { ShareButton } from "@/ui/share/ShareButton";
import { EnergySummary } from "@/screens/health/EnergySummary";
import { StrainRecoveryChart } from "@/ui/charts/StrainRecoveryChart";
import { StressChart } from "@/ui/charts/StressChart";
import { cn } from "@/ui/cn";
import { CARD_CLASS, CardFill, useCardStyle } from "@/ui/Card";
import { Icon } from "@/ui/Icon";
import { ActivityCard } from "@/ui/metrics/ActivityCard";
import { KeyStatRow } from "@/ui/metrics/KeyStatRow";
import { LABEL } from "@/ui/metrics/primitives";
import { ReasonPlaceholder } from "@/ui/metrics/ReasonPlaceholder";
import { ScoreDial } from "@/ui/metrics/ScoreDial";
import { SleepCard } from "@/ui/metrics/SleepCard";
import { EmptyState } from "@/ui/shells/EmptyState";
import { InfoCardTrigger } from "@/ui/shells/InfoButton";
import { InfoDialog } from "@/ui/shells/InfoDialog";
import { HeaderSentinel, PageShell } from "@/ui/shells/PageShell";
import { SectionShell } from "@/ui/shells/SectionShell";
import { useSelectedDay } from "@/ui/shells/DateSwitcher";
import { useShellCalendar, useShellSync } from "@/ui/shells/ShellStatus";
import { Text } from "@/ui/Text";
import { ring } from "@/ui/shadow";
import { useTheme } from "@/ui/theme";
import { ENERGY_INFO, STRAIN_RECOVERY_INFO, TONIGHT_INFO } from "../_lib/info";
import { statProps, stressSeries } from "../_lib/view";
import { HEALTH_KEY, healthQuery } from "../health/HealthScreen";
import { journalKey, journalQuery } from "../journal/query";
import { recoveryKey, recoveryQuery } from "../recovery/RecoveryScreen";
import { sleepKey, sleepQuery } from "../sleep/SleepScreen";
import { strainKey, strainQuery } from "../strain/StrainScreen";
import { useScreenReady } from "@/ui/shells/useScreenReady";
import { prefetch, useScreen, whenIdle, type Preload } from "../useScreen";
import { EditDashboardButton } from "./EditDashboard";
import { DetectedRow } from "../activity/ActivityCost";
import { HeartRateTile } from "./HeartRateTile";
import { HomeInsight } from "./HomeInsight";
import { HomeSkeleton } from "./HomeSkeleton";
import { CardButtonLink, GradientBanner, IconLink } from "./parts";
import { RecordedActivityCard, StartActivityButton, useRecordedRows, type RecordedRow } from "./RecordedActivities";
import { PlusKey } from "./PlusMenu";
import { TonightPlan } from "./TonightPlan";
import { push } from "@/ui/navigate";
import { Press } from "@/ui/Press";

const STRESS_TONE: Record<StressLevel, { chip: string; text: string }> = {
  low: { chip: "bg-stress-low/15", text: "text-stress-low-text" },
  medium: { chip: "bg-stress-medium/15", text: "text-stress-medium-text" },
  high: { chip: "bg-stress-high/15", text: "text-stress-high-text" },
};
/** A time or number inside a sentence (<t>…</t> in the keys). */
const NUM = <Text className="font-numeric tabular-nums" />;
const CHIP_BOX = "h-7 min-w-7 shrink-0 items-center justify-center rounded-md px-1";
/** Built when read, so the text follows the language. */
const noBandInfo = () => ({
  title: i18n.t("home:noBand.title"),
  body: (
    <>
      <Text className="text-[15px] leading-[22px] text-foreground-body">{i18n.t("home:noBand.scored")}</Text>
      <Text className="text-[15px] leading-[22px] text-foreground-body">{i18n.t("home:noBand.phoneShows")}</Text>
    </>
  ),
});

const go = (href: string) => push(href);
/** Modules that open with their own heading (or the week's banner): 32 px above them, 12 px above the cards between. */
const SPACED: ReadonlySet<HomeModule> = new Set(["myDay", "dashboard", "weekReview"]);

/** halo's Home with My Dashboard from Pulse's catalogue (src/queries/homeExtras.ts) and the stress tile's line. */
type HomePageVM = Omit<HomeVM, "dashboard"> & { dashboard: { empty: HomeDashboard["empty"] }; stressChart: HomeDashboard["stressChart"]; layout: HomeLayout };
/** Home's query and key; the opening and the date pill's steps load them ahead (src/screens/routes.ts). */
export const homeQuery = (d: string) => async (ctx: QueryCtx): Promise<HomePageVM> => {
  const [chosen, layout] = await Promise.all([dashboardChoice(), homeLayout()]);
  const [vm, dash] = await Promise.all([getHome(d, ctx), getHomeDashboard(d, ctx, chosen)]);
  return { ...vm, keyStats: dash.keyStats, dashboard: { empty: dash.empty }, stressChart: dash.stressChart, layout };
};
export const homeKey = (d: string) => ["home", d] as const;

/**
 * The other tabs are built once per app session while Home sits idle, each after its data is in memory, so the first tap
 * on a tab switches to a screen that already exists instead of building it under the finger. A preloaded tab renders its
 * header and then its body in a React transition (useBodyShown), and the tab navigator keeps it out of the freeze until
 * it is first shown. Only tabs: a preloaded stack page is popped by Back and built again (docs/learning.md, "Screens
 * open from memory").
 */
const builtTabs = new Set<string>();
const buildTab = (href: "/health" | "/journal" | "/more") => () => {
  if (builtTabs.has(href)) return;
  builtTabs.add(href);
  router.prefetch(href);
};
const read = ({ query, key }: Preload) => () => prefetch(query, key);

export function HomeScreen() {
  const [d] = useSelectedDay();
  const { timeZone } = useShellCalendar();
  const { data } = useScreen(homeQuery(d), homeKey(d));
  const keys = useScreen(async (ctx) => dashboardKeys(ctx, await dashboardChoice()), ["home-keys"]).data;
  // The web shows its skeleton on every navigation: another day's data is not this day's.
  const vm = data?.day === d && timeZone ? data : undefined;
  // What is one tap away loads as data while Home is in view and settled, one item per idle moment: the dials' screens,
  // the other tabs and the date pill's steps (the day before and after). On another day only the steps load: each query
  // reads SQLite on the JS thread, and stepping through days should not queue up a dial page's queries per step. The
  // dials' pages are not prerendered (router.prefetch): Back pops a prerendered page, and rendering it again on Home cost
  // two frames of 60-90 ms after every Back, more than a cold push of the page costs. The tabs are (buildTab above).
  const day = vm?.day;
  const today = vm?.today;
  const ready = useScreenReady();
  useFocusEffect(
    useCallback(() => {
      if (!day || !today || !ready) return;
      const steps = [addDays(day, -1), addDays(day, 1)].filter((d) => d <= today).map((d) => ({ query: homeQuery(d), key: homeKey(d) }));
      if (day !== today) return whenIdle(steps.map(read));
      return whenIdle([
        read({ query: sleepQuery(day), key: sleepKey(day) }),
        read({ query: recoveryQuery(), key: recoveryKey() }),
        read({ query: strainQuery(), key: strainKey() }),
        read({ query: healthQuery, key: HEALTH_KEY }),
        buildTab("/health"),
        read({ query: journalQuery(), key: journalKey() }),
        buildTab("/journal"),
        buildTab("/more"),
        ...steps.map(read),
      ]);
    }, [day, today, ready]),
  );
  return vm && timeZone ? <Home vm={vm} timeZone={timeZone} /> : <HomeSkeleton stats={keys} />;
}

function Home({ vm, timeZone }: { vm: HomePageVM; timeZone: string }) {
  const d = vm.day;
  const { today } = vm;
  const at = (href: string) => dayHref(href, d, today);
  const { dials } = vm;
  const { c } = useTheme();
  const { t } = useTranslation("home");
  const { firstDay } = useShellCalendar();
  const [, setDay] = useSelectedDay();
  // Swiping steps the day as the date pill's chevrons do, stopping at the first day and today.
  const onSwipe = (dir: -1 | 1) => {
    const next = stepDay(d, dir, today, firstDay);
    if (next !== d) setDay(next);
  };
  const dashboardKeysShown = useMemo(() => vm.keyStats.map((s) => s.key).filter(isDashboardKey), [vm.keyStats]);
  const imported = useMemo(() => vm.activities.items.flatMap((it) => (it.kind === "activity" ? [{ id: it.id, start: it.start, end: it.end }] : [])), [vm.activities.items]);
  const recorded = useRecordedRows(d, timeZone, imported);

  // Home's blocks under the dials, keyed as Edit Home stores them; null where the day has nothing to show.
  const modules: Record<HomeModule, ReactNode> = {
    alert: vm.monitorAlert && <MonitorAlert alert={vm.monitorAlert} href={at("/health/monitor")} />,
    heartRate: vm.isToday && <HeartRateTile phoneOnly={!!vm.phone} />,
    monitor: vm.phone ? (
      <PhoneActivity stats={vm.phone} link={{ d, today }} />
    ) : (
      <View className="flex-row gap-3">
        <View className="min-w-0 flex-1 flex-row"><MonitorCard vm={vm} href={at("/health/monitor")} /></View>
        <View className="min-w-0 flex-1 flex-row"><StressCard vm={vm} href={at("/health/stress")} timeZone={timeZone} /></View>
      </View>
    ),
    insights: vm.insights.length > 0 && <HomeInsight day={d} items={vm.insights.map((it) => ({ ...it, href: at(it.href) }))} />,
    myDay: (
      <SectionShell variant="section" title={t("section.myDay")} action={<PlusKey label={vm.isToday ? t("add.today") : t("add.day", { day: formatDay(d, DAY.short) })} />}>
        <View className="gap-3">
          {vm.outlook && <DayBanner outlook={vm.outlook} />}
          <ActivitiesCard vm={vm} recorded={recorded} at={at} timeZone={timeZone} />
        </View>
      </SectionShell>
    ),
    // Tonight's sleep and Energy Bank stay off Home until they have a value: a card that only holds a reason is noise.
    tonight: vm.isToday && vm.tonight.value && (
      <SectionShell variant="card" title={t("section.tonight")} info={TONIGHT_INFO} fill action={<IconLink href={at("/sleep?section=planner")} label={t("tonight.openPlanner")} icon={ChevronRight} />}>
        <TonightPlan plan={vm.tonight.value} timeZone={timeZone} />
      </SectionShell>
    ),
    journal: <JournalWeek vm={vm} at={at} />,
    energy: vm.energyBank.value && <EnergyCard eb={vm.energyBank.value} timeZone={timeZone} href={at("/health/energy")} />,
    dashboard: (
      <SectionShell variant="section" title={t("section.myDashboard")} action={<EditDashboardButton keys={dashboardKeysShown} empty={vm.dashboard.empty} />}>
        <View accessibilityRole="list" className="gap-2">
          {vm.keyStats.map((s) =>
            s.key === "stress" ? <StressTile key={s.key} vm={vm} href={at("/health/stress")} timeZone={timeZone} /> : <KeyStatRow key={s.key} variant="card" {...statProps(s, { d, today })} />,
          )}
        </View>
      </SectionShell>
    ),
    // One point cannot show a trend.
    strainRecovery: vm.strainRecovery.filter((p) => p.strain !== null || p.recovery !== null).length >= 2 && (
      <SectionShell variant="card" title={t("section.strainRecovery")} info={STRAIN_RECOVERY_INFO} fill>
        <StrainRecoveryChart points={vm.strainRecovery} today={d} />
      </SectionShell>
    ),
    weekReview: vm.weeklyTeaser && (
      <GradientBanner from={c["banner-from"]} to={c["banner-to"]} role="link" onPress={() => go(`/reports/${vm.weeklyTeaser!.period}`)}>
        <Icon icon={CalendarRange} size={22} tone="foreground" strokeWidth={1.5} />
        <Text className="min-w-0 flex-1 text-base font-semibold leading-[22px]">{t("section.weekReview")}</Text>
        <Text className="font-numeric text-xs font-medium leading-4 tabular-nums text-foreground-secondary">{rangeLabel(vm.weeklyTeaser.start, vm.weeklyTeaser.end)}</Text>
        <Icon icon={ChevronRight} size={20} tone="foreground-secondary" strokeWidth={1.75} />
      </GradientBanner>
    ),
  };
  const placed = vm.layout.order.filter((k) => !vm.layout.hidden.includes(k) && modules[k]).map((key) => ({ key, node: modules[key] }));

  return (
    <PageShell
      title={t("title")}
      layout="home"
      onSwipe={onSwipe}
      rings={{
        sleep: { value: dials.sleep.value, href: at("/sleep") },
        recovery: { value: dials.recovery.value, href: at("/recovery") },
        strain: { value: dials.strain.value, href: at("/strain") },
      }}
      slots={{
        top: (
          <View className="-mt-2">
            <View className="gap-3">
              {/* The wordmark centred, the share icon at the row's right end (the reference app's Home). */}
              <View className="items-center justify-center">
                <View accessibilityElementsHidden>
                  <Wordmark height={17} tone="foreground-secondary" />
                </View>
                {(dials.sleep.value ?? dials.recovery.value ?? dials.strain.value) !== null && (
                  <View className="absolute -right-3" style={{ top: (17 - 44) / 2 }}>
                    <ShareButton variant="inline" title={t("share.title")} heading={t("share.title")} date={formatDay(d, DAY.short)}>
                      <View className="w-full flex-row items-start justify-around">
                        <View className="flex-1 items-center"><ScoreDial variant="sleep" size="md" value={dials.sleep.value} reason={dials.sleep.reason} /></View>
                        <View className="flex-1 items-center"><ScoreDial variant="recovery" size="md" value={dials.recovery.value} reason={dials.recovery.reason} nightsLeft={dials.recovery.nightsLeft} /></View>
                        <View className="flex-1 items-center"><ScoreDial variant="strain" size="md" value={dials.strain.value} reason={dials.strain.reason} target={dials.strainTarget} /></View>
                      </View>
                    </ShareButton>
                  </View>
                )}
              </View>
              <FirstSync />
              {/* No provisional or other tags under the dials, as WHOOP's Home (owner, 2026-10-13); the dials' own pages show them. */}
              <View className="flex-row items-start justify-around">
                <View className="flex-1 items-center"><ScoreDial variant="sleep" size="md" value={dials.sleep.value} reason={dials.sleep.reason} href={at("/sleep")} /></View>
                <View className="flex-1 items-center">
                  <ScoreDial
                    variant="recovery"
                    size="md"
                    value={dials.recovery.value}
                    reason={dials.recovery.reason}
                    nightsLeft={dials.recovery.nightsLeft}
                    href={at("/recovery")}
                  />
                </View>
                <View className="flex-1 items-center"><ScoreDial variant="strain" size="md" value={dials.strain.value} reason={dials.strain.reason} target={dials.strainTarget} href={at("/strain")} /></View>
              </View>
              {/* The end of the collapse distance: the dials' bottom (the web's sentinel; -mt-3 cancels this column's gap). */}
              <HeaderSentinel className="-mt-3 h-0" />
              {dials.reason && (
                <View className="items-center pt-3">
                  {vm.phone ? (
                    <InfoCardTrigger info={noBandInfo()} className="flex-row items-center gap-1.5 rounded-md py-3">
                      <ReasonPlaceholder reason={dials.reason.reason} size="sm" copy={t("noBand.short")} />
                      <Icon icon={Info} size={14} tone="muted-foreground" strokeWidth={1.75} />
                    </InfoCardTrigger>
                  ) : (
                    <ReasonPlaceholder reason={dials.reason.reason} nightsLeft={dials.reason.nightsLeft} size="sm" />
                  )}
                </View>
              )}
            </View>
          </View>
        ),
        main: (
          <View>
            {placed.map(({ key, node }, i) => {
              // A module with its own heading (My Day, My Dashboard) or the week banner sits 32 px from the one above;
              // the cards that follow it read as part of it, 12 px apart, as when Home's order was fixed.
              // The vitals alert stands apart: 24 px below it, as when it sat above the modules.
              const space = i === 0 ? undefined : SPACED.has(key) || (key === "monitor" && vm.phone) ? "mt-8" : placed[i - 1].key === "alert" ? "mt-6" : "mt-3";
              // The insights stack can dismiss itself to nothing: it takes the spacing, so no empty margin stays behind.
              return key === "insights" && isValidElement<{ className?: string }>(node) ? (
                <Fragment key={key}>{cloneElement(node, { className: space })}</Fragment>
              ) : (
                <View key={key} className={space}>{node}</View>
              );
            })}
          </View>
        ),
        bottom: <CardButtonLink href="/edit-home" icon={Pencil} label={t("layout.edit")} />,
      }}
    />
  );
}

/** My Day's activities: imported and recorded ones in one list, newest first, then Start. */
function ActivitiesCard({ vm, recorded, at, timeZone }: { vm: HomePageVM; recorded: RecordedRow[]; at: (href: string) => string; timeZone: string }) {
  const { t } = useTranslation("home");
  return (
    <SectionShell variant="card" title={vm.activities.title} info={false} action={<IconLink href="/activities" label={t("activities.all")} icon={Maximize2} />}>
      {vm.activities.items.length || vm.activities.detected.length || recorded.length ? (
        <View className="gap-1.5">
          {/* Imported and recorded activities in one list, newest first, as the import orders its own. */}
          {[
            ...vm.activities.items.map((it) => ({ start: it.start, key: it.id, node:
              it.kind === "activity" ? (
                <ActivityCard key={it.id} name={it.name} kind={it.activityKind} strain={it.strain} start={it.start} end={it.end} distanceKm={it.distanceKm} paceS={it.paceS} href={activityHref(it.id)} timeZone={timeZone} />
              ) : (
                <SleepCard key={it.id} kind={it.kind} minutes={it.minutes} start={it.start} end={it.end} href={it.kind === "nap" ? napHref(it.id) : at("/sleep")} timeZone={timeZone} />
              ) })),
            ...recorded.map((row) => ({ start: row.start, key: row.session.id, node: <RecordedActivityCard key={row.session.id} row={row} timeZone={timeZone} /> })),
          ].sort((a, b) => b.start - a.start).map((row) => row.node)}
          {vm.activities.detected.map((it) => <DetectedRow key={`detected-${it.start}`} item={it} timeZone={timeZone} />)}
        </View>
      ) : (
        <EmptyState body={vm.isToday ? t("activities.emptyToday") : t("activities.emptyDay")} />
      )}
      {/* Start records one live on the phone; imported workouts arrive with the sync. */}
      {vm.isToday && <StartActivityButton className="mt-3" />}
    </SectionShell>
  );
}

function DayBanner({ outlook }: { outlook: NonNullable<HomeVM["outlook"]> }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const review = outlook.kind === "review";
  const glyph = review ? Moon : Sun;
  return (
    <>
      <GradientBanner from={review ? c["banner-from"] : c["outlook-from"]} to={review ? c["banner-to"] : c["outlook-to"]} role="button" onPress={() => setOpen(true)}>
        <Icon icon={glyph} size={22} tone="foreground-secondary" strokeWidth={1.5} />
        <Text className="min-w-0 flex-1 truncate text-base font-semibold leading-[22px]">{outlook.title}</Text>
        <Icon icon={ChevronRight} size={20} tone={review ? "coach-text" : "outlook-accent"} strokeWidth={1.75} />
      </GradientBanner>
      <InfoDialog open={open} onClose={() => setOpen(false)} title={outlook.title} icon={<Icon icon={glyph} size={28} tone="foreground" strokeWidth={1.5} />} body={outlook.body} />
    </>
  );
}

function JournalWeek({ vm, at }: { vm: HomePageVM; at: (href: string) => string }) {
  const { t } = useTranslation("home");
  return (
    <SectionShell variant="card" title={t("section.myJournal")} action={<IconLink href={at("/journal")} label={t("journal.open")} icon={ChevronRight} />}>
      <View accessibilityRole="list" className="flex-row pt-1">
        {vm.journalWeek.map((w) => {
          const current = w.day === vm.day;
          return (
            <Press
              activeBg="bg-accent"
              key={w.day}
              accessibilityRole="link"
              accessibilityLabel={t(w.done ? "journal.checkedIn" : "journal.noCheckIn", { day: formatDay(w.day, DAY.long) })}
              accessibilityState={{ selected: current }}
              onPress={() => go(dayHref("/journal", w.day, vm.today))}
              className="min-h-16 flex-1 items-center justify-center gap-2 rounded-lg"
            >
              <Text accessible={false} className={cn("text-xs font-bold uppercase leading-4 tracking-[0.1em]", current ? "text-foreground" : "text-muted-foreground")}>
                {formatDay(w.day, { weekday: "short" })}
              </Text>
              <View accessibilityElementsHidden className={cn("size-7 items-center justify-center rounded-full", w.done ? "bg-optimal" : "border border-foreground/25")}>
                {w.done && <Icon icon={Check} size={16} tone="background" strokeWidth={3} />}
              </View>
            </Press>
          );
        })}
      </View>
      <CardButtonLink href="/journal/insights" icon={Lightbulb} label={t("journal.insights")} className="mt-3" />
    </SectionShell>
  );
}

function MonitorAlert({ alert, href }: { alert: NonNullable<HomeVM["monitorAlert"]>; href: string }) {
  const { c } = useTheme();
  const { t } = useTranslation("home");
  const illness = alert.kind === "illness";
  const names = alert.names.length > 1 ? t("alert.namesAnd", { rest: alert.names.slice(0, -1).join(", "), last: alert.names.at(-1) }) : (alert.names[0] ?? t("alert.someVitals"));
  // ring-1 ring-recovery-red/60 (or warning/50): one more shadow on the card's own.
  const shadow = useCardStyle(ring(illness ? c["alert-ring"] : c["warning-ring"], { inset: false }));
  return (
    <View accessibilityRole="alert" className={`${CARD_CLASS} flex-row gap-x-3 px-4 py-3`} style={shadow}>
      <CardFill />
      <View className="pt-px">
        <Icon icon={illness ? CircleAlert : TriangleAlert} size={20} tone={illness ? "recovery-red-text" : "warning-text"} strokeWidth={1.75} />
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-base font-semibold leading-[22px]">{illness ? t("alert.illnessTitle") : t("alert.flaggedTitle", { count: alert.count })}</Text>
        <View className="gap-2">
          <Text className="text-[15px] leading-[22px] text-foreground-secondary">
            {illness ? t("alert.illnessBody") : t("alert.flaggedBody", { names, count: alert.names.length })}
          </Text>
          <Press activeOpacity={0.7} accessibilityRole="link" onPress={() => go(href)} hitSlop={{ left: 8, right: 8, top: 14, bottom: 14 }} className="flex-row items-center gap-0.5 self-start">
            <Text className="text-xs font-bold uppercase leading-4 tracking-[0.1em]">{t("monitor.view")}</Text>
            <Icon icon={ChevronRight} size={14} tone="foreground" strokeWidth={2} />
          </Press>
        </View>
      </View>
    </View>
  );
}

function PhoneActivity({ stats, link }: { stats: KeyStat[]; link: { d: string; today: string } }) {
  const { t } = useTranslation("home");
  // An odd count lets the first tile (steps) span the row as a wide strip that spells out its comparison.
  const wide = stats.length % 2 === 1;
  const rest = wide ? stats.slice(1) : stats;
  const rows: KeyStat[][] = [];
  for (let i = 0; i < rest.length; i += 2) rows.push(rest.slice(i, i + 2));
  return (
    <SectionShell variant="section" title={t("section.fromPhone")}>
      <View accessibilityRole="list" className="gap-3">
        {wide && <KeyStatRow variant="tile" {...statProps(stats[0], link)} wide />}
        {rows.map((row) => (
          <View key={row[0].key} className="flex-row gap-3">
            {row.map((s) => (
              <View key={s.key} className="min-w-0 flex-1 flex-row"><KeyStatRow variant="tile" {...statProps(s, link)} className="flex-1" /></View>
            ))}
          </View>
        ))}
      </View>
    </SectionShell>
  );
}

function MonitorLine({ chip, chipClass, top, topClass, bottom }: { chip: ReactNode; chipClass: string; top: string; topClass: string; bottom: string }) {
  return (
    <View className="min-w-0 flex-row items-center gap-2">
      <View className={cn(CHIP_BOX, chipClass)}>{chip}</View>
      <View className="min-w-0 flex-1">
        <Text className={cn("text-xs font-bold uppercase leading-4 tracking-[0.06em]", topClass)}>{top}</Text>
        {/* Wraps rather than truncates: "Day average" lost a pixel at 320 px. */}
        <Text className="text-xs font-medium leading-4 tabular-nums text-foreground-secondary">{bottom}</Text>
      </View>
    </View>
  );
}

/** A card with nothing to judge: one short line, no "--" chip. */
function EmptyLine({ text }: { text: string }) {
  return <Text className="my-auto text-[13px] font-medium leading-5 text-muted-foreground">{text}</Text>;
}

function MonitorCard({ vm, href }: { vm: HomePageVM; href: string }) {
  const { t } = useTranslation("home");
  const m = vm.monitor;
  return (
    <SectionShell variant="card" title={t("monitor.title")} info={false} href={href} fill>
      {m.value === null || m.value.inRange + m.value.flagged === 0 ? (
        // No vital judged yet (no readings, or every baseline still calibrating): never "Within range".
        <EmptyLine text={t("monitor.noReadings")} />
      ) : m.value.flagged === 0 ? (
        <MonitorLine chip={<Icon icon={Check} size={16} tone="optimal-text" strokeWidth={2.5} />} chipClass="bg-optimal/15" top={t("monitor.withinRange")} topClass="text-optimal-text" bottom={t("monitor.ofMetrics", { n: m.value.inRange, total: m.value.total })} />
      ) : (
        // The count names what the headline says: "1 of 4 metrics" under Out of range, never the in-range "3/4", which
        // read as three vitals out of range.
        <MonitorLine chip={<Icon icon={TriangleAlert} size={16} tone="warning-text" strokeWidth={2} />} chipClass="bg-warning/15" top={t("monitor.outOfRange")} topClass="text-warning-text" bottom={t("monitor.ofMetrics", { n: m.value.flagged, total: m.value.total })} />
      )}
    </SectionShell>
  );
}

function StressCard({ vm, href, timeZone }: { vm: HomePageVM; href: string; timeZone: string }) {
  const { t } = useTranslation("home");
  const s = vm.stress;
  if (s.value === null)
    return (
      <SectionShell variant="card" title={t("stress.title")} info={false} href={href} fill>
        <EmptyLine text={s.reason === "band_not_worn" ? t("stress.notWorn") : t("stress.noneScored")} />
      </SectionShell>
    );
  const tone = STRESS_TONE[s.value.level];
  return (
    <SectionShell variant="card" title={t("stress.title")} info={false} href={href} fill>
      <MonitorLine
        chip={<Text className={cn("font-numeric text-lg font-bold tabular-nums", tone.text)}>{formatValue("int", s.value.value)}</Text>}
        chipClass={tone.chip}
        top={STRESS_WORD[s.value.level]}
        topClass={tone.text}
        bottom={s.value.at !== null ? clock(s.value.at, timeZone) : t("stress.dayAverage")}
      />
    </SectionShell>
  );
}

function StressTile({ vm, href, timeZone }: { vm: HomePageVM; href: string; timeZone: string }) {
  const { t } = useTranslation("home");
  const s = vm.stress.value;
  const tone = s && STRESS_TONE[s.level];
  const data = useMemo(() => vm.stressChart && stressSeries(vm.stressChart), [vm.stressChart]);
  return (
    <SectionShell variant="card" title={t("stress.title")} info={false} href={href}>
      {s && tone && (
        <View className="-mt-1 mb-3 flex-row items-baseline justify-between gap-3">
          <Text className="text-xs font-medium leading-4 text-foreground-secondary">
            {s.at !== null ? (
              <Trans t={t} i18nKey="stress.lastUpdated" values={{ time: clock(s.at, timeZone) }} components={{ t: NUM }} />
            ) : (
              t("stress.dayAverage")
            )}
          </Text>
          <View className="flex-row items-baseline gap-1.5">
            <Text className={cn("text-xs font-bold uppercase leading-4 tracking-[0.1em]", tone.text)}>{STRESS_WORD[s.level]}</Text>
            <Text className="font-numeric text-base font-bold leading-5 tabular-nums text-foreground">{formatValue("int", s.value)}</Text>
          </View>
        </View>
      )}
      <StressChart variant="full" data={data} />
    </SectionShell>
  );
}

function EnergyCard({ eb, timeZone, href }: { eb: NonNullable<HomeVM["energyBank"]["value"]>; timeZone: string; href: string }) {
  const { t } = useTranslation("home");
  // The whole card opens Energy Bank's page (the drains, what charged it); the card is the summary.
  return (
    <SectionShell variant="card" title={t("section.energyBank")} info={ENERGY_INFO} fill href={href}>
      <EnergySummary eb={eb} timeZone={timeZone} chart fill />
    </SectionShell>
  );
}

function FirstSync() {
  const { t } = useTranslation("home");
  const s = useShellSync();
  if (!s || (s.connection !== "importing" && !(s.sync.state === "syncing" && s.sync.lastSuccessAt == null))) return null;
  const p = s.importProgress;
  return (
    <Text accessibilityLiveRegion="polite" className={cn(LABEL, "text-center text-muted-foreground")}>
      {p ? t("sync.progress", { percent: Math.floor(p.done / p.total * 100) }) : t("sync.syncing")}
    </Text>
  );
}
