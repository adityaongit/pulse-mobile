// Irregular rhythm notifications `/irn` (Pulse-only): each notification newest first, its alert windows with the
// heart rate in each (a sparkline of the beat-by-beat rate) and the day's numbers beside it. From the Google Health API.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { clock, DAY, formatDay } from "@/lib/format";
import { getIrnNotices } from "@/queries/heartRhythmExtras";
import { Card } from "@/ui/Card";
import { CAPTION } from "@/ui/metrics/primitives";
import { Sparkline } from "@/ui/metrics/Sparkline";
import { EmptyState } from "@/ui/shells/EmptyState";
import { TaskPage } from "@/ui/shells/TaskPage";
import { Text } from "@/ui/Text";
import { useScreen } from "../useScreen";
import { DayContextRows } from "./DayContext";

export function IrnPage() {
  const { t } = useTranslation("googleHealth");
  const { data } = useScreen(async (ctx) => ({ notices: await getIrnNotices(ctx), timeZone: ctx.timeZone }), ["irnPage"]);
  return (
    <TaskPage title={t("irn.title")}>
      {data && !data.notices.length && <EmptyState body={t("irn.empty")} />}
      {data && data.notices.length > 0 && (
        <View className="gap-4">
          <Text className="text-[15px] leading-[22px] text-foreground-secondary">{t("irn.intro")}</Text>
          {data.notices.map((n) => (
            <Card key={n.id} className="gap-3 p-4">
              <View className="gap-0.5">
                <Text className="text-[15px] font-semibold leading-[22px]">{formatDay(n.day, DAY.long)}</Text>
                <Text className={CAPTION}>{t("irn.windows", { count: n.windows.length })}</Text>
              </View>
              {n.windows.map((w) => (
                <View key={w.start} className="gap-1">
                  <View className="flex-row items-baseline justify-between gap-3">
                    <Text className="text-[15px] leading-[22px] tabular-nums">{t("irn.window", { start: clock(w.start * 1000, data.timeZone), end: clock(w.end * 1000, data.timeZone) })}</Text>
                    <Text className="text-[13px] leading-[18px] tabular-nums text-muted-foreground">{w.minBpm != null ? t("irn.windowBpm", { min: w.minBpm, max: w.maxBpm }) : t("irn.windowNoBeats")}</Text>
                  </View>
                  {w.bpm.length > 1 && (
                    <View className="h-10">
                      <Sparkline values={w.bpm} className="h-10" />
                    </View>
                  )}
                </View>
              ))}
              <DayContextRows context={n.context} />
            </Card>
          ))}
          <Text className={CAPTION}>{t("irn.disclaimer")}</Text>
        </View>
      )}
    </TaskPage>
  );
}
