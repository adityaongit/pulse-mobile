// Fitness `/health/fitness` (spec §7.10): latest values, no date switcher. Ported from pulse
// src/app/(app)/health/fitness/page.tsx and loading.tsx (the skeleton shows while the query runs).
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n/config";
import { DAY, formatDay, formatValue } from "@/lib/format";
import { getFitness } from "@/queries/health";
import type { FitnessVM } from "@/queries/types";
import { TrendChart, TrendChartSkeleton } from "@/ui/charts/TrendChart";
import { cn } from "@/ui/cn";
import { CAPTION, LABEL, StatusChip, ValueUnit } from "@/ui/metrics/primitives";
import { ReasonPlaceholder } from "@/ui/metrics/ReasonPlaceholder";
import { TickScale, TickScaleSkeleton } from "@/ui/metrics/TickScale";
import { cardInfo } from "@/ui/shells/cardInfo";
import { DetailShell } from "@/ui/shells/DetailShell";
import { EmptyState } from "@/ui/shells/EmptyState";
import type { InfoContent } from "@/ui/shells/InfoButton";
import { SectionShell } from "@/ui/shells/SectionShell";
import { Skeleton, SkeletonText } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { useScreen } from "../useScreen";
import { ErrorView } from "./ErrorView";
import { categoryTone, categoryWord, ordinal } from "./format";
import { FITNESS_INFO } from "./info";
import { LoadChart } from "./LoadChart";

const BODY = "text-[15px] leading-[22px] text-foreground-secondary";
// The engine's load status keys the copy: calibrates until its confidence reaches 0.35 (loadConfidence: active days in 42, recent ones).
const STATUS_KEY = { detraining: "detraining", optimal: "optimal", pushing: "pushing", high_risk: "highRisk" } as const;
const CATEGORIES = ["poor", "fair", "good", "excellent", "superior"];

/** The sex and age band in the sentence ("men 30-39"). */
const sexWord = (sex: string) => i18n.t(sex === "male" ? "health:fitness.men" : "health:fitness.women");

function Hero({ vo2 }: { vo2: FitnessVM["vo2"] }) {
  const { t } = useTranslation("health");
  const v = vo2.value;
  if (!v) return <EmptyState body={t("fitness.noVo2")} />;
  return (
    <View className="items-center gap-2 py-4">
      <ValueUnit value={formatValue("decimal1", v.value)} unit="ml/kg/min" className="text-center font-numeric text-[64px] font-bold leading-[64px] tracking-[-0.01em]" />
      <View className="flex-row items-center gap-3">
        <Text className={LABEL}>{i18n.t("metrics:label.vo2max")}</Text>
        <Text className={cn(LABEL, categoryTone(v.category))}>{categoryWord(v.category)}</Text>
      </View>
      <Text className={CAPTION}>{v.source === "run" ? t("fitness.fromRun", { day: formatDay(v.sourceDay, DAY.monthDay) }) : t("fitness.daily")}</Text>
    </View>
  );
}

/** Training Load's (i): what it compares, today's ratio and where the bands sit (the number lives here, not on the card). */
const loadInfo = (acwr: number | null): InfoContent => ({
  title: i18n.t("health:title.trainingLoad"),
  body: acwr === null ? i18n.t("health:fitness.loadInfo") : `${i18n.t("health:fitness.loadInfo")} ${i18n.t("health:fitness.loadRatio", { ratio: formatValue("decimal2", acwr) })}`,
});

export function FitnessScreen() {
  const { t } = useTranslation("health");
  const { data: vm, error, reload } = useScreen((ctx) => getFitness(ctx), ["fitness"]);
  if (!vm) return error ? <ErrorView detail title={t("title.fitness")} retry={reload} /> : <FitnessLoading />;
  const v = vm.vo2.value;
  const tl = vm.trainingLoad.value;
  const trend = vm.trend.points.some((p) => p.value !== null);
  const ffs = !vm.loadReason;

  return (
    <DetailShell
      title={t("title.fitness")}
      bodySkeleton={bodySkeleton()}
      info={FITNESS_INFO}
      hero={<Hero vo2={vm.vo2} />}
      summary={
        v && (
          <SectionShell variant="card" title={t("title.percentile")} info={cardInfo("Percentile")}>
            <TickScale
              variant="marker"
              label={t("fitness.percentileLabel")}
              metric={{ value: v.percentile, reason: null, provisional: false }}
              min={0}
              max={100}
              format="int"
              describe={t("fitness.describe", { category: categoryWord(v.category), sex: sexWord(v.sex), ageBand: v.ageBand })}
              bands={[
                { from: 0, to: 39.9, tone: "warning" },
                { from: 60, to: 100, tone: "optimal" },
              ]}
              ends={["0", "50", "100"]}
            />
            <View accessibilityElementsHidden className="mt-2 flex-row">
              {CATEGORIES.map((c) => (
                <Text key={c} numberOfLines={1} className={cn(CAPTION, "flex-1 text-center", c === v.category.toLowerCase() && "font-bold text-foreground")}>
                  {categoryWord(c)}
                </Text>
              ))}
            </View>
            <Text className={cn(CAPTION, "mt-3")}>{t("fitness.percentileLine", { ordinal: ordinal(v.percentile), sex: sexWord(v.sex), ageBand: v.ageBand })}</Text>
          </SectionShell>
        )
      }
      primary={
        // No VO2 max reading: the hero says so; an empty chart would say it twice.
        trend ? (
          <SectionShell variant="card" title={t("title.vo2Trend")} info={cardInfo("VO2 max trend")}>
            <TrendChart label={i18n.t("metrics:label.vo2max")} data={{ value: vm.trend.points.map((p) => ({ date: p.day, value: p.value })), reason: null, provisional: false }} unit="ml/kg/min" format="decimal1" colorBy="single" level direction="up" defaultRange="6m" />
          </SectionShell>
        ) : undefined
      }
      secondary={[
        // Training Load's status, or (with neither it nor the chart) the one reason both are waiting for.
        ...(tl || !ffs
          ? [
              <SectionShell key="load" variant="card" title={t("title.trainingLoad")} info={loadInfo(tl?.acwr ?? null)}>
                {tl ? (
                  <View className="gap-4">
                    <StatusChip tone={tl.tone} className="self-start">{t(`load.${STATUS_KEY[tl.status]}`)}</StatusChip>
                    <TickScale
                      variant="marker"
                      label={t("title.trainingLoad")}
                      metric={{ value: tl.acwr, reason: null, provisional: false }}
                      min={0.5}
                      max={2}
                      format="decimal2"
                      bands={[
                        { from: 0.8, to: 1.49, tone: "optimal" },
                        { from: 1.5, to: 2, tone: "warning" },
                      ]}
                      ends={["0.5", "1.0", "1.5", "2.0"]}
                    />
                    <Text className={BODY}>{t(`load.${STATUS_KEY[tl.status]}Body`)}</Text>
                  </View>
                ) : (
                  <ReasonPlaceholder reason="calibrating" size="md" copy={t("fitness.noLoad")} />
                )}
              </SectionShell>,
            ]
          : []),
        ...(ffs
          ? [
              <SectionShell key="ffs" variant="card" title={t("title.fitnessLoad")} info={{ title: t("title.fitnessLoad"), body: t("fitness.ffsCaption") }}>
                <LoadChart load={vm.load} />
              </SectionShell>,
            ]
          : []),
      ]}
    />
  );
}

const loadingPrimary = () => (
  <SectionShell variant="card" title={i18n.t("health:title.vo2Trend")} info={cardInfo("VO2 max trend")}>
    <TrendChartSkeleton />
  </SectionShell>
);

const loadingSecondary = () => [
  <SectionShell key="load" variant="card" title={i18n.t("health:title.trainingLoad")} info={false}>
    <View accessibilityElementsHidden className="gap-4">
      <Skeleton className="h-6 w-20 rounded-md" />
      <TickScaleSkeleton variant="marker" />
      <View>
        <SkeletonText lh={22} fs={15} className="w-full" />
        <SkeletonText lh={22} fs={15} className="w-1/2" />
      </View>
    </View>
  </SectionShell>,
  <SectionShell key="ffs" variant="card" title={i18n.t("health:title.fitnessLoad")} info={false}>
    <View accessibilityElementsHidden>
      <Skeleton className="h-[220px] rounded-lg bg-skeleton" />
    </View>
  </SectionShell>,
];

/** Below the fold while a cold push slides in: the loading state's first sections. */
const bodySkeleton = () => (
  <>
    {loadingPrimary()}
    <View className="gap-3">{loadingSecondary().slice(0, 2)}</View>
  </>
);

/** Fitness loading (spec §7.10, §5.19): no date row; the VO2 max hero with Percentile, the VO2 max trend, then Training Load and the load trend. */
function FitnessLoading() {
  const { t } = useTranslation("health");
  return (
    <DetailShell
      loading
      title={t("title.fitness")}
      hero={
        <View accessibilityElementsHidden className="items-center gap-2 py-4">
          <SkeletonText lh={64} fs={64} className="w-[133px]" />
          <View className="flex-row items-center gap-3">
            <Text className={LABEL}>{i18n.t("metrics:label.vo2max")}</Text>
            <SkeletonText className="w-16" />
          </View>
          <SkeletonText className="w-32" />
        </View>
      }
      summary={
        <SectionShell variant="card" title={t("title.percentile")} info={cardInfo("Percentile")}>
          <View accessibilityElementsHidden>
            <TickScaleSkeleton variant="marker" />
            <View className="mt-2 flex-row">
              {CATEGORIES.map((c) => (
                <Text key={c} numberOfLines={1} className={cn(CAPTION, "flex-1 text-center")}>
                  {categoryWord(c)}
                </Text>
              ))}
            </View>
            <SkeletonText className="mt-3 w-64" />
          </View>
        </SectionShell>
      }
      primary={loadingPrimary()}
      bodySkeleton={bodySkeleton()}
      secondary={loadingSecondary()}
    />
  );
}
