// A heart-rhythm record's day beside the person's own numbers (Pulse-only): resting HR, Recovery, last night's HRV
// against the usual, Stress, the night's sleep and the day before's journal. Rows only for what is known.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { hmm } from "@/lib/format";
import type { DayContext } from "@/queries/heartRhythmExtras";
import { CAPTION } from "@/ui/metrics/primitives";
import { Text } from "@/ui/Text";

const ROW = "flex-row items-baseline justify-between gap-3";
const VALUE = "shrink text-right text-[15px] leading-[22px] tabular-nums text-foreground-secondary";

export function DayContextRows({ context, avgBpm }: { context: DayContext; avgBpm?: number | null }) {
  const { t } = useTranslation("googleHealth");
  const rows: [string, string][] = [];
  if (context.restingHr != null) rows.push([t("context.restingHr"), `${Math.round(context.restingHr)} bpm`]);
  if (context.recovery != null) rows.push([t("context.recovery"), `${Math.round(context.recovery)} %`]);
  if (context.hrv != null) {
    const value = Math.round(context.hrv);
    rows.push([t("context.hrv"), context.hrvVsUsual === "above" ? t("context.hrvAbove", { value }) : context.hrvVsUsual === "below" ? t("context.hrvBelow", { value }) : context.hrvVsUsual === "usual" ? t("context.hrvUsual", { value }) : `${value} ms`]);
  }
  if (context.stress != null) rows.push([t("context.stress"), String(Math.round(context.stress))]);
  if (context.sleepMin != null) rows.push([t("context.sleep"), hmm(context.sleepMin)]);
  if (context.tags.length) rows.push([t("context.tags"), context.tags.join(", ")]);
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-[13px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
        {t("context.title")}
      </Text>
      {avgBpm != null && context.restingHr != null && <Text className="text-[15px] leading-[22px]">{t("context.avgVsRest", { avg: avgBpm, rest: Math.round(context.restingHr) })}</Text>}
      {rows.length ? (
        rows.map(([label, value]) => (
          <View key={label} className={ROW}>
            <Text className="text-[15px] leading-[22px]">{label}</Text>
            <Text className={VALUE}>{value}</Text>
          </View>
        ))
      ) : (
        <Text className={CAPTION}>{t("context.none")}</Text>
      )}
    </View>
  );
}
