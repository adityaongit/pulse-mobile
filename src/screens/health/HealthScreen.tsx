// The web sizes skeleton bars in `ch` (the width of a digit); React Native has no such unit, so a digit is taken as 0.52 em of the
// Barlow numerals and the widths are written in px.
// Health hub `/health` (spec §7.6): today's values; each card links to its detail screen. Ported from pulse
// src/app/(app)/health/page.tsx and loading.tsx (the skeleton shows while the query runs).
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n/config";
import { Activity, Check, Heart, Stethoscope, Thermometer, TriangleAlert, Wind, type LucideIcon } from "lucide-react-native";
import type { ChipTone } from "@/lib/bands";
import { formatValue, hmm } from "@/lib/format";
import { metricLabel } from "@/lib/metricLabels";
import { getBloodPressureSummary } from "@/queries/bloodPressure";
import { loadDays, loadSeries, type QueryCtx, todayOf } from "@/queries/common";
import { getHealthHub } from "@/queries/health";
import { energyBankVM } from "@/queries/home";
import type { HealthHubVM, VitalKey } from "@/queries/types";
import { StressChart, StressChartSkeleton } from "@/ui/charts/StressChart";
import { cn } from "@/ui/cn";
import { Icon } from "@/ui/Icon";
import { CAPTION, LABEL, StatusChip, ValueUnit } from "@/ui/metrics/primitives";
import { TickScale, TickScaleSkeleton } from "@/ui/metrics/TickScale";
import { cardInfo } from "@/ui/shells/cardInfo";
import { MetricState } from "@/ui/shells/MetricState";
import { PageShell } from "@/ui/shells/PageShell";
import { SectionShell } from "@/ui/shells/SectionShell";
import { Skeleton, SkeletonText } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { useScreen } from "../useScreen";
import { AgeOrb } from "./AgeOrb";
import { CardButton } from "./CardButton";
import { ErrorView } from "./ErrorView";
import { categoryTone, categoryWord, ordinal } from "./format";
import { LastReading } from "./LastReading";
import { Fast, Slow } from "./pace";
import { HrvStatusCard } from "./HrvStatusCard";
import { HealthExtras } from "./HealthExtras";
import { INSET_ROW } from "@/ui/Card";

const TILE = "font-numeric text-4xl leading-10 font-bold tracking-[-0.01em]";
const EMPTY = "text-[15px] leading-[22px] text-foreground-secondary";

type HubVital = Exclude<VitalKey, "spo2">;
const VITAL_ICON: Record<HubVital, LucideIcon> = { resp: Wind, restingHr: Heart, hrv: Activity, skinTempDev: Thermometer, bp: Stethoscope };
const VITAL_ORDER: HubVital[] = ["resp", "restingHr", "hrv", "skinTempDev", "bp"];
/** The tile's short name (five columns leave no room for the full one); RHR and HRV are glossary terms. */
const SHORT_KEY = { resp: "shortResp", skinTempDev: "shortTemp", bp: "shortBp", restingHr: "shortRhr", hrv: "shortHrv" } as const satisfies Record<HubVital, string>;
const shortOf = (key: HubVital) => i18n.t(`health:hub.${SHORT_KEY[key]}`);
const ACWR_KEY: Record<ChipTone, "optimal" | "pushing" | "highRisk" | "detraining"> = { optimal: "optimal", warning: "pushing", alert: "highRisk", neutral: "detraining" };

const skeleton = <Skeleton className="h-16 w-full" />;
const Chip = () => <Skeleton className="h-6 w-24 rounded-md" />;

/** "Slower vs. last week" / "Faster vs. last week" / "No change vs. last week" (spec §6), from the week-on-week pace change. */
function paceChip(delta: number | null) {
  if (delta === null) return null;
  if (Math.abs(delta) < 0.05) return { tone: "neutral" as const, dir: "flat" as const, text: i18n.t("health:pace.noChange") };
  return delta < 0 ? { tone: "optimal" as const, dir: "down" as const, text: i18n.t("health:pace.slower") } : { tone: "warning" as const, dir: "up" as const, text: i18n.t("health:pace.faster") };
}

/**
 * The hub's age block (health-02, health-04): the orb on the page with no card around it, then the Pace of Aging card
 * (the ruler and its week-on-week chip) ending in GO TO HEALTHSPAN.
 */
function AgeBlock({ m }: { m: HealthHubVM["healthspan"] }) {
  const { t } = useTranslation("health");
  return (
    <MetricState
      metric={m}
      skeleton={skeleton}
      renderReason={() => (
        <SectionShell variant="card" title={t("title.healthspan")} info={false} href="/health/healthspan">
          <Text className={EMPTY}>{t("hub.noHealthspan")}</Text>
        </SectionShell>
      )}
    >
      {(v, meta) => {
        const chip = paceChip(v.paceDelta);
        return (
          <View className="gap-6">
            <View className="items-center py-2">
              <AgeOrb age={v.pulseAge} deltaYears={v.deltaYears} provisional={meta.provisional} size={260} />
            </View>
            <SectionShell
              variant="card"
              title={t("title.paceOfAging")}
              info={false}
              action={
                chip && (
                  <StatusChip tone={chip.tone} delta={chip.dir}>
                    {chip.text}
                  </StatusChip>
                )
              }
            >
              <View className="gap-5">
                <TickScale
                  variant="marker"
                  label={t("title.paceOfAging")}
                  metric={v.pace === null ? { value: null, reason: "calibrating", provisional: false } : { value: v.pace, reason: null, provisional: meta.provisional }}
                  min={-1}
                  max={3}
                  format="decimal1"
                  unit="x"
                  describe={v.pace === null ? undefined : v.pace < 1 ? t("pace.younger") : v.pace > 1 ? t("pace.older") : t("pace.normal")}
                  ends={["−1.0x", "1.0x", "3.0x"]}
                  leading={<Slow />}
                  trailing={<Fast />}
                />
                <CardButton href="/health/healthspan">{t("hub.goHealthspan")}</CardButton>
              </View>
            </SectionShell>
          </View>
        );
      }}
    </MetricState>
  );
}

/** The five vitals against last night's range; blood pressure only once a reading exists (MonitorScreen's rule). */
function Monitor({ m, hasBp }: { m: HealthHubVM["monitor"]; hasBp: boolean }) {
  const { t } = useTranslation("health");
  const order = hasBp ? VITAL_ORDER : VITAL_ORDER.filter((k) => k !== "bp");
  return (
    <MetricState metric={m} skeleton={skeleton} renderReason={() => <Text className={EMPTY}>{t("hub.noReadingsLastNight")}</Text>}>
      {(v) => {
        const all = v.inRange === v.total;
        return (
          <View className="gap-4">
            <View className="flex-row">
              {order.map((key, i) => {
                const short = shortOf(key);
                const status = v.vitals.find((x) => x.key === key)?.status ?? "no_data";
                const ok = status === "in_range";
                const label = t("hub.vitalAria", { short, state: status === "no_data" ? t("hub.noReading") : ok ? t("hub.inRange") : t("hub.outRange") });
                return (
                  <View key={key} accessible accessibilityLabel={label} className={cn("min-w-0 flex-1 items-center gap-2 px-1", i > 0 && "border-l border-border")}>
                    <Icon icon={VITAL_ICON[key]} size={24} tone="muted-foreground" strokeWidth={1.75} />
                    <Text accessibilityElementsHidden numberOfLines={1} className={cn(LABEL, "w-full text-center")}>
                      {short}
                    </Text>
                    <View accessibilityElementsHidden className={cn("size-5 items-center justify-center rounded-sm", status === "no_data" ? "bg-secondary" : ok ? "bg-optimal/15" : "bg-warning/15")}>
                      {status === "no_data" ? null : ok ? <Icon icon={Check} size={14} tone="optimal-text" strokeWidth={2.5} /> : <Icon icon={TriangleAlert} size={12} tone="warning-text" strokeWidth={2.5} />}
                    </View>
                  </View>
                );
              })}
            </View>
            <View className={cn(INSET_ROW, "flex-row items-center gap-3 py-2.5")}>
              <View className={cn("size-5 shrink-0 items-center justify-center rounded-sm", all ? "bg-optimal" : "bg-warning")}>
                {all ? <Icon icon={Check} size={14} tone="background" strokeWidth={3} /> : <Icon icon={TriangleAlert} size={12} tone="primary-foreground" strokeWidth={2.5} />}
              </View>
              <Text className="text-[15px] leading-[22px] tabular-nums">{t("hub.rangeCount", { inRange: v.inRange, total: v.total })}</Text>
            </View>
          </View>
        );
      }}
    </MetricState>
  );
}

function Stress({ m }: { m: HealthHubVM["stress"] }) {
  const { t } = useTranslation("health");
  return (
    <MetricState metric={m} skeleton={skeleton} renderReason={() => <Text className={EMPTY}>{t("hub.noStress")}</Text>}>
      {(v, meta) => {
        const typical = v.typicalHighMin;
        const dir = typical === null ? null : v.highMin < typical - 1 ? "down" : v.highMin > typical + 1 ? "up" : "flat";
        const tone: ChipTone = dir === "down" ? "optimal" : dir === "up" ? "warning" : "neutral";
        const spark = { value: { points: v.spark.map((p) => ({ t: p.t, value: p.v })) }, reason: null, provisional: meta.provisional };
        return (
          <View className="flex-row items-end gap-4">
            {/* shrink: the web's auto column, which gives way (its label and chip wrap) before it pushes past the card. */}
            <View className="shrink gap-2">
              <Text className={LABEL}>{t("hub.highStress")}</Text>
              <Text className={cn(TILE, "tabular-nums")}>{hmm(v.highMin)}</Text>
              {dir && (
                <StatusChip tone={tone} delta={dir}>
                  {t("hub.vsTypical", { weekday: v.weekday })}
                </StatusChip>
              )}
            </View>
            <View className="min-w-0 flex-1">
              <StressChart variant="spark" data={spark} />
            </View>
          </View>
        );
      }}
    </MetricState>
  );
}

/** VO2 max and, beside it, Training Load's status word (its ratio is on the Fitness page's info). */
function Fitness({ m }: { m: HealthHubVM["fitness"] }) {
  const { t } = useTranslation("health");
  return (
    <MetricState metric={m} skeleton={skeleton} renderReason={() => <Text className={EMPTY}>{t("fitness.noVo2")}</Text>}>
      {(v) => (
        <View className="flex-row items-start justify-between gap-4">
          <View className="min-w-0 shrink gap-1">
            <ValueUnit value={formatValue("decimal1", v.vo2max)} unit="ml/kg/min" className={TILE} />
            <Text className={cn(LABEL, categoryTone(v.category))}>{categoryWord(v.category)}</Text>
            <Text className={CAPTION}>{t("hub.percentileForAge", { ordinal: ordinal(v.percentile) })}</Text>
          </View>
          {v.acwr !== null && v.acwrTone && (
            <View className="shrink-0 items-end gap-2">
              <Text className={LABEL}>{t("title.trainingLoad")}</Text>
              <StatusChip tone={v.acwrTone} className="self-end">{t(`load.${ACWR_KEY[v.acwrTone]}`)}</StatusChip>
            </View>
          )}
        </View>
      )}
    </MetricState>
  );
}

function HeartRate({ hr, now }: { hr: NonNullable<HealthHubVM["heartRate"]>; now: number }) {
  return (
    <View className="gap-1">
      <ValueUnit value={String(hr.bpm)} unit="bpm" className={TILE} />
      {/* The web's <LastReading> is inline-flex in a block: it sits in a 24 px line box (the page's 1.5 line height), measured 6 px above and 3 px below the 16 px caption. */}
      <View className="pb-[3px] pt-1.5">
        <LastReading t={hr.t} now={now} />
      </View>
    </View>
  );
}

/** Energy Bank's level now on its meter; the card opens the page. Hidden until there is a level. */
function EnergyCard({ level }: { level: number }) {
  return (
    <SectionShell variant="card" title={i18n.t("home:section.energyBank")} info={false} href="/health/energy">
      <TickScale variant="meter" label={i18n.t("home:energy.label")} metric={{ value: level, reason: null, provisional: false }} min={0} max={100} format="int" unit="%" />
    </SectionShell>
  );
}

/** The way to Nutrition (spec §7.22): today's calories and protein eaten. */
function NutritionCard({ food }: { food?: Food }) {
  const { t } = useTranslation("health");
  const has = !!food && (food.kcal !== null || food.protein !== null);
  return (
    <SectionShell variant="card" title={t("title.nutrition")} info={false} href="/nutrition">
      {!food ? (
        <SkeletonText lh={40} fs={36} className="w-[120px]" />
      ) : has ? (
        <View className="flex-row gap-6">
          {food.kcal !== null && (
            <View className="gap-1">
              <Text className={LABEL}>{metricLabel("calories_in")}</Text>
              <ValueUnit value={formatValue("grouped", food.kcal)} unit="kcal" className={TILE} />
            </View>
          )}
          {food.protein !== null && (
            <View className="gap-1">
              <Text className={LABEL}>{metricLabel("protein")}</Text>
              <ValueUnit value={formatValue("int", food.protein)} unit="g" className={TILE} />
            </View>
          )}
        </View>
      ) : (
        <Text className={EMPTY}>{i18n.t("nutrition:today.nothing")}</Text>
      )}
    </SectionShell>
  );
}

type Food = { kcal: number | null; protein: number | null };

/** The Health tab's query and key; Home prefetches them. */
export const healthQuery = async (ctx: QueryCtx) => {
  const today = todayOf(ctx);
  const [vm, bp, rows, series] = await Promise.all([getHealthHub(ctx), getBloodPressureSummary(today, ctx), loadDays(ctx, today, today), loadSeries(ctx, today, "energy_bank")]);
  const row = rows.get(today);
  const food: Food = { kcal: row?.extra.calories_in ?? null, protein: row?.extra.protein ?? null };
  return {
    vm,
    now: ctx.now * 1000,
    // MonitorScreen's rule: a reading on the day, before it, or in the 30 days to it.
    hasBp: !!bp.latest.value || !!bp.latestPrior || bp.history.length > 0,
    energy: energyBankVM(ctx, row, today, true, series).value?.current ?? null,
    food,
  };
};
export const HEALTH_KEY = ["health"] as const;

export function HealthScreen() {
  const { t } = useTranslation("health");
  // `now` is the query's clock (epoch ms): "2 minutes ago" is as of the load.
  const { data, error, reload } = useScreen(healthQuery, HEALTH_KEY);
  if (!data) return error ? <ErrorView title={t("title.health")} retry={reload} /> : <HealthLoading />;
  const { vm, now, hasBp, energy, food } = data;
  return (
    <PageShell title={t("title.health")}>
      {/* The reference app's order (health-01, 02, 04): Stress Monitor, the age block, then Health Monitor; Pulse's
          HRV Status, Energy Bank, Fitness, Heart rate and Nutrition follow. */}
      <View className="gap-3">
        <SectionShell variant="card" title={t("title.stressMonitor")} info={false} href="/health/stress">
          <Stress m={vm.stress} />
        </SectionShell>
        <AgeBlock m={vm.healthspan} />
        <SectionShell variant="card" title={t("title.healthMonitor")} info={false} href="/health/monitor">
          <Monitor m={vm.monitor} hasBp={hasBp} />
        </SectionShell>
        <HrvStatusCard row />
        {energy !== null && <EnergyCard level={energy} />}
        <SectionShell variant="card" title={t("title.fitness")} info={cardInfo("Fitness")} href="/health/fitness">
          <Fitness m={vm.fitness} />
        </SectionShell>
        {/* No band reading ever: nothing to show, so no card. */}
        {vm.heartRate && (
          <SectionShell variant="card" title={t("title.heartRate")} info={cardInfo("Heart rate")} href="/health/monitor">
            <HeartRate hr={vm.heartRate} now={now} />
          </SectionShell>
        )}
        <NutritionCard food={food} />
        <HealthExtras />
      </View>
    </PageShell>
  );
}

/** Health hub loading (spec §7.6, §5.19, R42): Stress Monitor, the orb and the Pace of Aging card, then the linked cards, each body laid out as the real one with its static labels. */
function HealthLoading() {
  const { t } = useTranslation("health");
  return (
    <PageShell loading title={t("title.health")}>
      <View className="gap-3">
        <SectionShell variant="card" title={t("title.stressMonitor")} info={false} href="/health/stress">
          <View accessibilityElementsHidden className="flex-row items-end gap-4">
            <View className="gap-2">
              <Text className={LABEL}>{t("hub.highStress")}</Text>
              <SkeletonText lh={40} fs={36} className="w-[75px]" />
              <Chip />
            </View>
            <View className="min-w-0 flex-1">
              <StressChartSkeleton variant="spark" />
            </View>
          </View>
        </SectionShell>
        <View accessibilityElementsHidden className="gap-6">
          <View className="items-center py-2">
            <View className="size-[260px] items-center justify-center rounded-full border-2 border-dial-track">
              <SkeletonText lh={40} fs={40} className="w-[83px]" />
            </View>
          </View>
          <SectionShell variant="card" title={t("title.paceOfAging")} info={false} action={<Chip />}>
            <View className="gap-5">
              <TickScaleSkeleton variant="marker" />
              <Skeleton className="h-12 w-full rounded-xl" />
            </View>
          </SectionShell>
        </View>
        <SectionShell variant="card" title={t("title.healthMonitor")} info={false} href="/health/monitor">
          <View accessibilityElementsHidden className="gap-4">
            <View className="flex-row">
              {Array.from({ length: 5 }, (_, i) => (
                <View key={i} className={cn("flex-1 items-center gap-2 px-1", i > 0 && "border-l border-border")}>
                  <Skeleton className="size-6 rounded-md" />
                  <SkeletonText lh={16} fs={12} className="w-[25px]" />
                  <Skeleton className="size-5 rounded-sm" />
                </View>
              ))}
            </View>
            <View className={cn(INSET_ROW, "flex-row items-center gap-3 py-2.5")}>
              <Skeleton className="size-5 shrink-0 rounded-sm" />
              <SkeletonText lh={22} fs={15} className="w-32" />
            </View>
          </View>
        </SectionShell>
        <SectionShell variant="card" title={t("title.fitness")} info={cardInfo("Fitness")} href="/health/fitness">
          <View accessibilityElementsHidden className="flex-row items-start justify-between gap-4">
            <View className="gap-1">
              <SkeletonText lh={40} fs={36} className="w-[75px]" />
              <SkeletonText lh={16} fs={12} className="w-20" />
              <SkeletonText lh={16} fs={12} className="w-40" />
            </View>
            <View className="items-end gap-2">
              <Text className={LABEL}>{t("title.trainingLoad")}</Text>
              <Chip />
            </View>
          </View>
        </SectionShell>
        <SectionShell variant="card" title={t("title.heartRate")} info={cardInfo("Heart rate")} href="/health/monitor">
          <View accessibilityElementsHidden className="gap-1">
            <SkeletonText lh={40} fs={36} className="w-[75px]" />
            <SkeletonText lh={16} fs={12} className="w-28" />
          </View>
        </SectionShell>
        <NutritionCard />
      </View>
    </PageShell>
  );
}
