import type { ReactNode } from "react"
import { Pressable, ScrollView, View } from "react-native"
import { Trans, useTranslation } from "react-i18next"
import { router, useLocalSearchParams } from "expo-router"
import { dayLabel, formatValue, hmm } from "@/lib/format"
import { activityHref, dayHref, napHref } from "@/lib/url"
import { ACTIVITY_PAGE_DAYS, getActivities } from "@/queries/activities"
import type { Totals, TravelKind, TravelTotals } from "@/queries/travelTotals"
import { quantity } from "@/lib/units"
import { SleepCard } from "@/ui/metrics/SleepCard"
import type { ActivitiesVM } from "@/queries/types"
import { i18n } from "@/i18n/config"
import { cn } from "@/ui/cn"
import { Card } from "@/ui/Card"
import { Text } from "@/ui/Text"
import { ActivityCard, type ActivityKind, TimelineSkeleton } from "@/ui/metrics/ActivityCard"
import { DetailShell } from "@/ui/shells/DetailShell"
import { EmptyState } from "@/ui/shells/EmptyState"
import { GROUP_LABEL, MORE_COLUMN } from "@/ui/shells/LinkList"
import { CAPTION } from "@/screens/_lib/view"
import { ScreenError } from "@/screens/recovery/shared"
import type { QueryCtx } from "@/queries/ctx"
import { useScreen } from "@/screens/useScreen"
import { Press } from "@/ui/Press";
import { InfoButton } from "@/ui/shells/InfoButton"
import { ActivityCostList, costInfo, DetectedRow, measured } from "./ActivityCost"

type Kind = ActivityKind | "sleep" | "nap"
const itemKind = (a: Group["items"][number]): Kind => a.kind === "activity" ? a.activityKind : a.kind
const KIND_LABEL: Record<Kind, () => string> = {
  sleep: () => i18n.t("ui:timeline.sleep"),
  nap: () => i18n.t("ui:timeline.nap"),
  run: () => i18n.t("strain:activities.kindRun"),
  ride: () => i18n.t("strain:activities.kindRide"),
  walk: () => i18n.t("strain:activities.kindWalk"),
  strength: () => i18n.t("strain:activities.kindStrength"),
  workout: () => i18n.t("strain:activities.kindWorkout"),
}
const STAT_LABEL = "text-xs leading-4 font-bold tracking-[0.1em] text-foreground-secondary uppercase"
const PILL = "h-9 shrink-0 items-center justify-center rounded-full px-4"
const PILL_TEXT = "text-xs font-bold tracking-[0.1em] uppercase"

type Group = ActivitiesVM["groups"][number]

/** The route params as the web's query: `days` (`?days=`, only past one page) and `kind` ("" is none, as the date's "" is today). */
const setQuery = ({ days, kind }: { days: number; kind: Kind | null }) =>
  router.setParams({ days: days > ACTIVITY_PAGE_DAYS ? String(days) : "", kind: kind ?? "" })

/** The days the list covers, from the route's `days`: whole pages, one at least. */
export const activitiesDays = (raw: string | undefined) => Math.min(120, Math.max(1, Math.round(Number(raw) / ACTIVITY_PAGE_DAYS) || 1)) * ACTIVITY_PAGE_DAYS
/** The page's query and key; the tap that opens the page loads them (src/screens/routes.ts). */
export const activitiesQuery = (days: number) => async (ctx: QueryCtx) => ({ timeZone: ctx.timeZone, vm: await getActivities(days, ctx) })
export const activitiesKey = (days: number) => ["activities", days] as const

export function ActivitiesScreen() {
  const { t } = useTranslation("strain")
  const sp = useLocalSearchParams<{ days?: string; kind?: string }>()
  const days = activitiesDays(sp.days)
  const { data, error, reload } = useScreen(activitiesQuery(days), activitiesKey(days))

  if (!data) return error ? <ScreenError title={t("activities.title")} retry={reload} /> : <ActivitiesSkeleton />
  const { vm, timeZone } = data
  const kinds = [...new Set(vm.groups.flatMap((g) => g.items.map(itemKind)))]
  const kind = kinds.find((k) => k === sp.kind) ?? null
  const groups = vm.groups
    // Detected activities have no sport to filter by: they show under "All" only.
    .map((g) => (kind ? { ...g, items: g.items.filter((a) => itemKind(a) === kind), detected: [] } : g))
    .filter((g) => g.items.length || (!kind && (g.detected.length || g.day === vm.today)))
  const items = groups.flatMap((g) => g.items)
  const costs = vm.cost?.items.filter((x) => (!kind || x.kind === kind) && measured(x)) ?? []

  return (
    <DetailShell
      title={t("activities.title")}
      backHref="/"
      primary={
        <View className={MORE_COLUMN}>
          {items.length > 0 && <Summary items={items} days={days} />}
          {kinds.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={t("activities.sport")} style={{ marginHorizontal: -16, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 6 }}>
              {[null, ...kinds].map((k) => (
                <Pressable
                  key={k ?? "all"}
                  accessibilityRole="link"
                  accessibilityState={{ selected: kind === k }}
                  hitSlop={{ top: 4, bottom: 4 }}
                  onPress={() => setQuery({ days, kind: k })}
                  className={cn(PILL, kind === k && "bg-secondary")}
                >
                  <Text className={cn(PILL_TEXT, kind === k ? "text-foreground" : "text-muted-foreground")}>{k ? KIND_LABEL[k]() : t("activities.all")}</Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {kind && kind in vm.totals && <TotalsCard t={vm.totals[kind as TravelKind]!} />}
          {vm.cost && costs.length > 0 && (
            <View className="gap-2">
              <View className="flex-row items-center justify-between gap-3 pr-2">
                <Text accessibilityRole="header" className={GROUP_LABEL}>{t("activities.recoveryCost")}</Text>
                <InfoButton info={costInfo(t("activities.recoveryCost"), vm.cost)} label={t("activities.recoveryCost")} variant="card" />
              </View>
              <ActivityCostList vm={vm.cost} items={costs} />
            </View>
          )}
          {groups.map((g) => (
            <Day key={g.day} g={g} today={vm.today} timeZone={timeZone} />
          ))}
          {!items.length && groups.length <= 1 && !vm.older && <EmptyState body={t("activities.empty")} />}
          {vm.older ? (
            <Press activeBg="bg-fill-faint" accessibilityRole="link" onPress={() => setQuery({ days: days + ACTIVITY_PAGE_DAYS, kind })} className="h-11 items-center justify-center self-center rounded-full px-5">
              <Text className="text-xs font-bold uppercase tracking-[0.1em] text-foreground-body">{t("activities.showOlder")}</Text>
            </Press>
          ) : (
            items.length > 0 && <Text className={cn(CAPTION, "text-center")}>{t("activities.noOlder")}</Text>
          )}
        </View>
      }
    />
  )
}

/** Count, total time and average activity Strain over what the list shows. */
function Summary({ items, days }: { items: Group["items"]; days: number }) {
  const { t } = useTranslation("strain")
  const minutes = items.reduce((m, a) => m + (a.end - a.start) / 60_000, 0)
  const strains = items.flatMap((a) => (a.kind !== "activity" || a.strain.value === null ? [] : [a.strain.value]))
  const avg = strains.length ? strains.reduce((a, b) => a + b, 0) / strains.length : null
  const stat = (value: ReactNode, label: string) => (
    <View className="min-w-0 flex-1 gap-1">
      <Text className="font-numeric text-2xl font-bold leading-7 tabular-nums">{value}</Text>
      <Text className={STAT_LABEL}>{label}</Text>
    </View>
  )
  return (
    <View accessibilityLabel={t("activities.lastDays", { count: days })} className="gap-2">
      <Text accessibilityRole="header" className={GROUP_LABEL}>
        {t("activities.lastDays", { count: days })}
      </Text>
      <Card className="flex-row gap-3 px-4">
        {stat(items.length, t("activities.statActivity", { count: items.length }))}
        {stat(hmm(minutes), t("activities.statTime"))}
        {avg !== null && stat(<Text className="text-strain-text">{formatValue("pct", avg)}</Text>, t("activities.statAvgStrain"))}
      </Card>
    </View>
  )
}

/** This week and month for the picked sport, against the ones before (#83). */
function TotalsCard({ t: totals }: { t: TravelTotals }) {
  const { t } = useTranslation("strain")
  const d = quantity("km")
  const km = (x: Totals) => `${formatValue("decimal1", d.value(x.km))} ${d.unit}`
  const col = (label: string, cur: Totals, prev: Totals, prevLabel: string) => (
    <View className="min-w-0 flex-1 gap-1">
      <Text className={STAT_LABEL}>{label}</Text>
      <Text className="font-numeric text-2xl font-bold leading-7 tabular-nums">{km(cur)}</Text>
      <Text className="font-numeric text-xs leading-4 tabular-nums text-foreground-body">{t("activities.totalsLine", { time: hmm(cur.minutes), count: cur.count })}</Text>
      <Text className="font-numeric text-xs leading-4 tabular-nums text-muted-foreground">{t("activities.totalsPrev", { period: prevLabel, distance: km(prev), time: hmm(prev.minutes) })}</Text>
    </View>
  )
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className={GROUP_LABEL}>{t("activities.totals")}</Text>
      <Card className="flex-row gap-3 px-4">
        {col(t("activities.thisWeek"), totals.week, totals.lastWeek, t("activities.lastWeek"))}
        {col(t("activities.thisMonth"), totals.month, totals.lastMonth, t("activities.lastMonth"))}
      </Card>
    </View>
  )
}

function Day({ g, today, timeZone }: { g: Group; today: string; timeZone: string }) {
  const { t } = useTranslation("strain")
  return (
    <View accessibilityLabel={dayLabel(g.day, today)} className="gap-2">
      <View className="flex-row items-baseline justify-between gap-3 px-1">
        <Text accessibilityRole="header" className={GROUP_LABEL.replace("px-1 ", "")}>
          {dayLabel(g.day, today)}
        </Text>
        <Text className="shrink font-numeric text-xs font-medium leading-4 tabular-nums text-muted-foreground" numberOfLines={1}>
          {g.steps !== null && t("activities.steps", { value: formatValue("grouped", g.steps) })}
          {g.steps !== null && g.dayStrain !== null && " · "}
          {g.dayStrain !== null && (
            <Trans t={t} i18nKey="activities.dayStrain" values={{ value: formatValue("pct", g.dayStrain) }} components={{ b: <Text className="font-bold text-strain-text" /> }} />
          )}
        </Text>
      </View>
      {g.items.length || g.detected.length ? (
        <Card className="p-1.5">
          <View className="gap-1.5">
            {[
              ...g.items.map((a) => ({ start: a.start, row: a.kind === "activity" ? <ActivityCard key={`activity-${a.id}`} name={a.name} kind={a.activityKind} strain={a.strain} start={a.start} end={a.end} distanceKm={a.distanceKm} paceS={a.paceS} href={activityHref(a.id)} timeZone={timeZone} /> : <SleepCard key={`${a.kind}-${a.id}`} kind={a.kind} minutes={a.minutes} start={a.start} end={a.end} href={a.kind === "nap" ? napHref(a.id) : dayHref("/sleep", g.day, today)} timeZone={timeZone} /> })),
              ...g.detected.map((d) => ({ start: d.start, row: <DetectedRow key={`detected-${d.start}`} item={d} timeZone={timeZone} /> })),
            ]
              .sort((a, b) => b.start - a.start)
              .map((x) => x.row)}
          </View>
        </Card>
      ) : (
        <Card className="px-4">
          <Text className={CAPTION}>{t("activities.noneToday")}</Text>
        </Card>
      )}
    </View>
  )
}

function LoadingPrimary() {
  const { t } = useTranslation("strain")
  return (
    <View className={MORE_COLUMN}>
      <View className="gap-2">
        <Text className={GROUP_LABEL}>{t("activities.lastDays", { count: 30 })}</Text>
        <Card style={{ height: 92 }} />
      </View>
      {[1, 2].map((n) => (
        <View key={n} className="gap-2">
          <Text className={GROUP_LABEL}>{" "}</Text>
          <Card className="p-1.5">
            <TimelineSkeleton rows={n} />
          </Card>
        </View>
      ))}
    </View>
  )
}

/** Activities' loading state: the summary card and two day groups at their final size (spec §5.19). */
function ActivitiesSkeleton() {
  const { t } = useTranslation("strain")
  return (
    <DetailShell
      loading
      title={t("activities.title")}
      primary={<LoadingPrimary />}
    />
  )
}
