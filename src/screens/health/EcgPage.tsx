// An ECG reading's page (the web shows it in a `?ecg=<id>` ResponsiveSheet, "ECG reading"; pulse monitor/HeartRhythm.tsx).
// Pulse adds the reading's trace when Google Health sent it (EcgStrip) and the day's numbers beside it (DayContext).
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { DAY, formatDay } from "@/lib/format";
import { getMonitor } from "@/queries/health";
import { StatusChip, ValueUnit, CAPTION } from "@/ui/metrics/primitives";
import { EmptyState } from "@/ui/shells/EmptyState";
import { TaskPage } from "@/ui/shells/TaskPage";
import { Text } from "@/ui/Text";
import { getEcgDetail } from "@/queries/heartRhythmExtras";
import { useScreen } from "../useScreen";
import { DayContextRows } from "./DayContext";
import { EcgStrip } from "./EcgStrip";
import { bpm, rhythmDisclaimer } from "./HeartRhythm";

export function EcgPage() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { t } = useTranslation("health");
  // halo has no single-reading query: the reading comes from the Health Monitor's heart rhythm (ECGs from an older Google import).
  const { data: shown } = useScreen(async (ctx) => (await getMonitor(ctx.today, ctx)).heartRhythm.ecg.find((e) => e.id === id) ?? null, ["ecgPage", id]);
  const { data: detail } = useScreen((ctx) => (id ? getEcgDetail(ctx, id) : Promise.resolve(null)), ["ecgDetail", id]);
  const { t: tg } = useTranslation("googleHealth");
  return (
    <TaskPage title={t("title.ecgReading")}>
      {/* Opened without a reading it knows (a bare link, or one Health Connect no longer has), it says so: before, the page was empty. */}
      {shown === null && <EmptyState body={t("rhythm.pageEmpty")} />}
      {shown && (
        <View className="gap-4">
          <View className="items-start gap-2">
            <ValueUnit value={bpm(shown)} unit={t("rhythm.bpmAvg")} className="font-numeric text-4xl font-bold leading-10 tracking-[-0.01em]" />
            <StatusChip tone={shown.tone}>{shown.label}</StatusChip>
          </View>
          <Text className="text-[15px] leading-[22px] tabular-nums text-foreground-secondary">
            {t("rhythm.pageAt", { day: formatDay(shown.day, DAY.long), time: shown.time })}
          </Text>
          <Text className="text-[15px] leading-[22px]">{shown.explanation}</Text>
          {detail?.trace ? (
            <View className="gap-2">
              <EcgStrip trace={detail.trace} />
              <Text className={CAPTION}>{tg("ecg.traceNote")}</Text>
            </View>
          ) : (
            detail && <Text className={CAPTION}>{tg("ecg.noTrace")}</Text>
          )}
          {detail && <DayContextRows context={detail.context} avgBpm={shown.avgBpm} />}
          <Text className={CAPTION}>{rhythmDisclaimer()}</Text>
        </View>
      )}
    </TaskPage>
  );
}
