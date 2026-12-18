// Healthspan `/health/healthspan?d=` (spec §7.7): the ISO week containing `d`. Ported from pulse
// src/app/(app)/health/healthspan/page.tsx and loading.tsx (the skeleton shows while the query runs).
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n/config";
import { AGE_LABEL, formatValue, MISSING, rangeLabel } from "@/lib/format";
import { getHealthspan } from "@/queries/health";
import type { HealthspanVM } from "@/queries/types";
import { TrendChart, TrendChartSkeleton } from "@/ui/charts/TrendChart";
import { cn } from "@/ui/cn";
import { ContributorRowSkeleton } from "@/ui/metrics/ContributorRow";
import { InsightCard, InsightCardSkeleton } from "@/ui/metrics/InsightCard";
import { CAPTION } from "@/ui/metrics/primitives";
import { TickScale, TickScaleSkeleton } from "@/ui/metrics/TickScale";
import { cardInfo } from "@/ui/shells/cardInfo";
import { DetailShell } from "@/ui/shells/DetailShell";
import { ShareButton } from "@/ui/share/ShareButton";
import { SectionShell } from "@/ui/shells/SectionShell";
import { useNarrow } from "@/ui/shells/layout";
import { SkeletonText } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { AgeOrb } from "./AgeOrb";
import { ContributorCard } from "./ContributorCard";
import { useDayScreen } from "./day";
import { ErrorView } from "./ErrorView";
import { FirstAge } from "./FirstAge";
import { HEALTHSPAN_INFO } from "./info";
import { Fast, Slow } from "./pace";

/** The one glow in the app (spec §2.6, docs/design/orb.md): the Pulse Age orb. `compact`: the collapsed header's 108 px orb. */
function Orb({ vm, compact }: { vm: HealthspanVM; compact?: boolean }) {
  const { t } = useTranslation("health");
  const r = vm.result.value;
  if (compact)
    // Hangs 8 px below the stats' centre line, about 30 px past the band, as in [latest-healthspan-collapsed-2].
    return (
      <View style={{ transform: [{ translateY: 8 }] }}>
        <AgeOrb compact age={r?.pulseAge ?? null} deltaYears={r?.deltaYears ?? null} reason={vm.result.reason} />
      </View>
    );
  // No Pulse Age: the orb carries the one reason; the checklist below says what is missing.
  return (
    <View className="items-center gap-3">
      <AgeOrb age={r?.pulseAge ?? null} deltaYears={r?.deltaYears ?? null} provisional={vm.result.provisional} reason={vm.result.reason} size={300} />
      {r && <Text className={cn(CAPTION, "text-center tabular-nums")}>{t("healthspan.yourAge", { age: formatValue("decimal1", vm.age) })}</Text>}
      {r && vm.result.provisional && <Text className={cn(CAPTION, "text-center")}>{t("healthspan.firmsUp")}</Text>}
    </View>
  );
}

function WhatIfPlan({ items }: { items: HealthspanVM["plan"] }) {
  const { t } = useTranslation("health");
  return (
    <SectionShell variant="card" title={t("whatIf.title")}>
      <Text className={CAPTION}>{t("whatIf.intro")}</Text>
      {items.map(({ key, target, benefitYears, reached, observed }) => (
        <View key={key} className="mt-3 gap-1 border-t border-border pt-3">
          <Text className="text-[15px] font-semibold">{t(`whatIf.${key}`, { target: formatValue(key === "sleepHours" ? "decimal1" : "grouped", target) })}</Text>
          <Text className={CAPTION}>{t("whatIf.benefit", { years: formatValue("decimal2", benefitYears) })}</Text>
          <Text className={CAPTION}>{t(key === "steps" || key === "sleepHours" ? "whatIf.days" : "whatIf.weeks", { reached, observed })}</Text>
        </View>
      ))}
    </SectionShell>
  );
}

export function HealthspanScreen() {
  const { t } = useTranslation("health");
  const { data, error, reload } = useDayScreen("healthspan", getHealthspan);
  if (!data) return error ? <ErrorView detail title={t("title.healthspan")} retry={reload} /> : <HealthspanLoading />;
  const { vm } = data;
  const r = vm.result.value;
  // halo leaves Pace of Aging out until 21 of the last 31 days have a Recovery: calibrating until then.
  const pace = r && r.pace !== null ? { value: r.pace, reason: null, provisional: r.paceProvisional } : { value: null, reason: r ? ("calibrating" as const) : vm.result.reason, provisional: false };
  const hasHistory = vm.history.some((p) => p.value !== null);
  const group = (g: "sleep" | "strain" | "fitness") => vm.contributors.filter((c) => c.group === g);
  const n = vm.nextUpdateInDays;
  // Collapsed header stats ([latest-healthspan-collapsed-1..5]): years younger in green, older in amber; pace in white.
  const older = !!r && r.deltaYears > 0;
  const stats = r
    ? ({
        left: { value: formatValue("decimal1", Math.abs(r.deltaYears)), label: older ? t("healthspan.yearsOlder") : t("healthspan.yearsYounger"), tone: older ? "warning" : "optimal" },
        right: { value: r.pace !== null ? `${formatValue("decimal1", r.pace)}x` : MISSING, label: t("title.paceOfAging") },
      } as const)
    : undefined;
  const paceInfo = { title: t("title.paceOfAging"), body: r?.paceProvisional ? `${t("healthspan.paceNormal")} ${t("healthspan.paceProvisional")}` : t("healthspan.paceNormal") };

  return (
    <DetailShell
      title={t("title.healthspan")}
      bodySkeleton={bodySkeleton()}
      subtitle={n > 0 ? t("healthspan.nextUpdate", { count: n }) : undefined}
      dateSwitcher={{ mode: "week" }}
      info={HEALTHSPAN_INFO}
      share={
        r && (
          <ShareButton title={t("title.healthspan")} date={rangeLabel(vm.weekStart, vm.weekEnd)}>
            <AgeOrb age={r.pulseAge} deltaYears={r.deltaYears} provisional={vm.result.provisional} reason={vm.result.reason} size={240} />
          </ShareButton>
        )
      }
      ground="healthspan"
      hero={<Orb vm={vm} />}
      stats={stats}
      collapse
      summary={
        // No Pulse Age yet: what it is waiting for, in place of an empty Pace of Aging.
        !r ? (
          <FirstAge vm={vm} />
        ) : (
          <SectionShell variant="card" title={t("title.paceOfAging")} info={paceInfo}>
            <TickScale
              variant="marker"
              label={t("title.paceOfAging")}
              metric={pace}
              min={-1}
              max={3}
              format="decimal1"
              unit="x"
              describe={r && r.pace !== null ? (r.pace < 1 ? t("pace.younger") : r.pace > 1 ? t("pace.older") : t("pace.normal")) : undefined}
              ends={["−1.0x", "1.0x", "3.0x"]}
              leading={<Slow />}
              trailing={<Fast />}
            />
          </SectionShell>
        )
      }
      insight={vm.insight ? <InsightCard title={vm.insight.title} body={vm.insight.body} /> : undefined}
      primary={
        hasHistory ? (
          <SectionShell variant="card" title={t("title.ageHistory")} info={cardInfo("Pulse Age history")}>
            <TrendChart
              label={AGE_LABEL}
              data={{ value: vm.history.map((p) => ({ date: p.day, value: p.value })), reason: null, provisional: false }}
              format="decimal1"
              colorBy="single"
              level
              fixedRange="6m"
              reference={{ y: vm.age, label: t("healthspan.yourAgeRef") }}
            />
          </SectionShell>
        ) : undefined
      }
      // Without a Pulse Age the checklist above stands for the factors; their cards would be rows of "not yet".
      secondary={
        r
          ? [
              ...(vm.plan.length ? [<WhatIfPlan key="whatIf" items={vm.plan} />] : []),
              <ContributorCard key="sleep" title={t("group.sleep")} items={group("sleep")} />,
              <ContributorCard key="strain" title={t("group.strain")} items={group("strain")} />,
              <ContributorCard key="fitness" title={t("group.fitness")} items={group("fitness")} />,
            ]
          : undefined
      }
    />
  );
}

/** A contributor card: `n` healthspan rows, as ContributorCard lays them out. */
function Contributors({ title, n }: { title: string; n: number }) {
  return (
    <SectionShell variant="card" title={title} fill>
      <View>
        {Array.from({ length: n }, (_, i) => (
          <View key={i} className={cn(i > 0 && "border-t border-border")}>
            <ContributorRowSkeleton variant="healthspan" />
          </View>
        ))}
      </View>
    </SectionShell>
  );
}

const loadingPrimary = () => (
  <SectionShell variant="card" title={i18n.t("health:title.ageHistory")} info={cardInfo("Pulse Age history")}>
    <TrendChartSkeleton />
  </SectionShell>
);

const loadingSecondary = () => [
  <Contributors key="sleep" title={i18n.t("health:group.sleep")} n={2} />,
  <Contributors key="strain" title={i18n.t("health:group.strain")} n={4} />,
  <Contributors key="fitness" title={i18n.t("health:group.fitness")} n={3} />,
];

/** Below the fold while a cold push slides in: the loading state's first sections. */
const bodySkeleton = () => (
  <>
    {loadingPrimary()}
    <View className="gap-3">{loadingSecondary().slice(0, 2)}</View>
  </>
);

/**
 * Healthspan loading (spec §7.7, §5.19): the week row, the 300 px orb as its rim, Pace of Aging, the insight, Pulse Age
 * history, then the Sleep (2), Strain (4) and Fitness (3) contributors.
 */
function HealthspanLoading() {
  // The orb's own cap (AgeOrb): never wider than the page column.
  const orb = Math.min(300, useNarrow().width - 32);
  return (
    <DetailShell
      loading
      title={i18n.t("health:title.healthspan")}
      dateSwitcher={{ mode: "week" }}
      ground="healthspan"
      hero={
        <View accessibilityElementsHidden className="items-center gap-3">
          <View className="items-center justify-center rounded-full border-2 border-dial-track" style={{ width: orb, height: orb }}>
            <SkeletonText lh={56} fs={56} className="w-[116px]" />
          </View>
          <SkeletonText className="w-24" />
        </View>
      }
      summary={
        <SectionShell variant="card" title={i18n.t("health:title.paceOfAging")} info={false}>
          <View accessibilityElementsHidden>
            <TickScaleSkeleton variant="marker" />
          </View>
        </SectionShell>
      }
      insight={<InsightCardSkeleton title />}
      primary={loadingPrimary()}
      bodySkeleton={bodySkeleton()}
      secondary={loadingSecondary()}
    />
  );
}
