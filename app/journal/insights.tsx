import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { useLocalSearchParams } from "expo-router";
import { getJournalInsights } from "@/queries/journal";
import { LoadError } from "@/screens/journal/LoadError";
import { ImpactList, insightsInfo, MetricToggle, parseMetric, Unlock } from "@/screens/journal/insights";
import { useScreen } from "@/screens/useScreen";
import { DriverListSkeleton } from "@/ui/metrics/DriverList";
import { DetailShell } from "@/ui/shells/DetailShell";
import { Skeleton, SkeletonText } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";

const INTRO = "max-w-[65ch] text-[15px] leading-[22px] text-foreground-secondary";

/** Behaviour insights `/journal/insights?m=` (spec §7.12, journey 7). The caveat about cause sits behind the header (i). */
export default function JournalInsights() {
  const { t } = useTranslation("journal");
  const metric = parseMetric(useLocalSearchParams<{ m?: string }>().m);
  const { data: vm, error, loading, reload } = useScreen((ctx) => getJournalInsights(metric, ctx), ["journalInsights", metric]);

  if (!vm)
    return (
      <DetailShell
        loading={loading}
        title={t("insights.title")}
        info={insightsInfo()}
        hero={
          error ? undefined : (
            <View accessibilityElementsHidden className="w-full gap-4">
              <SkeletonText className="w-full" lh={22} fs={15} />
              <Skeleton className="h-11 w-[140px] rounded-lg" />
            </View>
          )
        }
        summary={error ? <LoadError retry={reload} /> : <DriverListSkeleton rows={6} />}
      />
    );

  return (
    <DetailShell
      title={t("insights.title")}
      info={insightsInfo()}
      hero={
        <View className="w-full gap-4">
          <Text className={INTRO}>{t("insights.intro")}</Text>
          <MetricToggle metric={metric} />
        </View>
      }
      summary={<ImpactList vm={vm} />}
      footer={vm.needsMore.length > 0 ? <Unlock needsMore={vm.needsMore} /> : undefined}
    />
  );
}
