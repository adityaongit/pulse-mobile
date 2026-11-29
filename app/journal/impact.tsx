import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { router, useLocalSearchParams } from "expo-router";
import { formatValue } from "@/lib/format";
import { getJournalInsights } from "@/queries/journal";
import { insightsInfo, MetricToggle, parseMetric, WORD } from "@/screens/journal/insights";
import { useScreen } from "@/screens/useScreen";
import { cn } from "@/ui/cn";
import { DriverList } from "@/ui/metrics/DriverList";
import { InfoButton } from "@/ui/shells/InfoButton";
import { TaskPage } from "@/ui/shells/TaskPage";
import { Text } from "@/ui/Text";

/** A behaviour's detail (the web's impact sheet, `?behaviour=`): /journal/impact?m=hrv&behaviour=alcohol. */
export default function ImpactPage() {
  const { t } = useTranslation("journal");
  const { m, behaviour } = useLocalSearchParams<{ m?: string; behaviour?: string }>();
  const metric = parseMetric(m);
  const { data: vm } = useScreen((ctx) => getJournalInsights(metric, ctx), ["journalInsights", metric]);
  const item = vm?.items.find((i) => i.key === behaviour);
  const info = <InfoButton info={insightsInfo()} label={t("insights.title")} variant="header" />;
  if (!vm) return <TaskPage title={t("insights.behaviour")}>{null}</TaskPage>;
  // Opened without a behaviour it knows (a bare pulse://journal/impact): the impact list, a row opening its detail here.
  // With too few check-ins the list says so (DriverList's empty state).
  if (!item)
    return (
      <TaskPage title={t("insights.behaviour")} action={info}>
        <View className="gap-4 pt-2">
          <MetricToggle metric={metric} />
          <DriverList variant="impact" unit={vm.unit} data={{ value: vm.items, reason: null, provisional: false }} onSelect={(k) => router.setParams({ behaviour: k })} outcome={WORD[metric]} />
        </View>
      </TaskPage>
    );

  // HRV's effect is in standard deviations, which mean nothing on screen: it reads as Higher or Lower, with no averages.
  // ponytail: words only for HRV; ms once the query reports HRV's arms in ms.
  const sd = vm.unit === "SD";
  const hero = sd ? t(item.delta > 0 ? "insights.higher" : "insights.lower") : `${formatValue("signedInt", item.delta)}%`;
  const pct = (v: number | null) => (v === null ? null : `${formatValue("int", v)}%`);
  const tone = item.effect === "positive" ? "text-optimal-text" : item.effect === "negative" ? "text-warning-text" : "text-foreground-secondary";
  const rows = [
    [t("insights.effect"), t(item.effect === "none" ? "insights.unclear" : "insights.clear")],
    [t("insights.daysWith"), item.yes === null || item.yes === undefined ? null : String(item.yes)],
    [t("insights.daysWithout"), item.no === null || item.no === undefined ? null : String(item.no)],
    ...(sd ? [] : [[t("insights.averageWith"), pct(item.avgWith)], [t("insights.averageWithout"), pct(item.avgWithout)]]),
  ].filter((r): r is [string, string] => r[1] !== null);
  return (
    <TaskPage title={item.label} action={info}>
      <View className="gap-4 pt-2">
        <View>
          <Text className={cn("font-numeric text-4xl font-bold leading-10 tracking-[-0.01em] tabular-nums", tone)}>{hero}</Text>
          <Text className="text-[15px] leading-[22px] text-foreground-secondary">{t("insights.nextDay", { word: WORD[metric] })}</Text>
        </View>
        <View>
          {rows.map(([k, v], i) => (
            <View key={k} className={cn("min-h-11 flex-row items-center justify-between gap-3 border-border", i > 0 && "border-t")}>
              <Text className="text-[15px] leading-[22px] text-foreground-secondary">{k}</Text>
              <Text className="font-numeric text-[15px] font-semibold leading-[22px] tabular-nums">{v}</Text>
            </View>
          ))}
        </View>
      </View>
    </TaskPage>
  );
}
