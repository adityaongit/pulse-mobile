// "What moves it": a daily outcome's factors (src/queries/drivers.ts), the clear differences first, then the ones with
// no clear difference; factors short of days are counted, not listed. Used by Blood pressure and Glucose.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import type { ChipTone } from "@/lib/bands";
import type { DriverLabel } from "@/core/algorithms/drivers";
import type { DriverRow } from "@/queries/drivers";
import { Group, NOTE, Row, valueText } from "@/screens/labs/parts";
import { StatusChip } from "@/ui/metrics/primitives";
import { Text } from "@/ui/Text";

const TONE: Record<DriverLabel, ChipTone> = { higher: "warning", lower: "optimal", no_clear_effect: "neutral", not_enough_data: "neutral" };
const LABEL_KEY = { higher: "label.higher", lower: "label.lower", no_clear_effect: "label.noClear", not_enough_data: "label.notEnough" } as const;
const NO_CLEAR_SHOWN = 5;

const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${valueText(Math.abs(v), 0)}`;

export function Drivers({ title, intro, drivers, unit }: { title: string; intro: string; drivers: DriverRow[]; unit: string }) {
  const { t } = useTranslation("drivers");
  const clear = drivers.filter((d) => d.label === "higher" || d.label === "lower");
  const unclear = drivers.filter((d) => d.label === "no_clear_effect").slice(0, NO_CLEAR_SHOWN);
  const short = drivers.filter((d) => d.label === "not_enough_data").length;
  const fmt = (v: number | null) => (v == null ? "--" : `${valueText(v, 0)} ${unit}`);
  return (
    <Group title={title}>
      <Text className={NOTE}>{intro}</Text>
      {[...clear, ...unclear].map((d) => (
        <Row
          key={d.factor}
          label={d.name}
          description={[t("line", { with: fmt(d.meanYes), without: fmt(d.meanNo), yes: d.nYes, no: d.nNo }), d.ciLow != null && d.ciHigh != null && `${t("range", { low: signed(d.ciLow), high: signed(d.ciHigh) })} ${unit}`].filter(Boolean).join("\n")}
          aside={
            <View className="shrink-0 items-end">
              <StatusChip tone={TONE[d.label]}>{d.delta != null && d.label !== "no_clear_effect" ? `${signed(d.delta)} ${unit}` : t(LABEL_KEY[d.label])}</StatusChip>
            </View>
          }
        />
      ))}
      {!clear.length && !unclear.length && <Text className={NOTE}>{t("none")}</Text>}
      {short > 0 && <Text className={NOTE}>{t("short", { count: short })}</Text>}
      <Text className={NOTE}>{t("note")}</Text>
    </Group>
  );
}
