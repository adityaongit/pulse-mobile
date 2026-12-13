// One marker across every panel `/labs/marker/<key>`: the latest result, the history drawn against the guideline
// limit, and each result linking to its panel. Pulse-only.
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { DAY, formatDay } from "@/lib/format";
import { markerOf } from "@/lib/labs";
import { getMarker } from "@/queries/labs";
import { LoadError } from "@/screens/trends/parts";
import { useScreen } from "@/screens/useScreen";
import { ValueUnit } from "@/ui/metrics/primitives";
import { Sparkline } from "@/ui/metrics/Sparkline";
import { DetailShell } from "@/ui/shells/DetailShell";
import { EmptyState } from "@/ui/shells/EmptyState";
import { MORE_COLUMN } from "@/ui/shells/LinkList";
import { Text } from "@/ui/Text";
import { FlagChip, Group, NOTE, rangeText, Row, valueText } from "./parts";

export function MarkerScreen() {
  const { t } = useTranslation("labs");
  const { key } = useLocalSearchParams<{ key?: string }>();
  const { data: vm, error, reload } = useScreen((ctx) => getMarker(ctx, key ?? ""), ["labMarker", key]);
  if (error && vm === undefined) return <LoadError title={t("title")} reload={reload} />;
  if (vm === null) return <DetailShell title={t("title")} primary={<EmptyState body={t("history.none")} />} />;
  const decimals = markerOf(vm?.key)?.decimals ?? 2;
  const band = vm?.ref && vm.ref.low != null && vm.ref.high != null ? { low: vm.ref.low, high: vm.ref.high } : null;
  return (
    <DetailShell
      title={vm?.label ?? t("title")}
      loading={!vm}
      primary={
        vm && (
          <View className={MORE_COLUMN}>
            {vm.latest ? (
              <View className="gap-2">
                <Text className={NOTE}>{`${t("history.latest")} · ${formatDay(vm.latest.day, DAY.full)}`}</Text>
                <ValueUnit value={valueText(vm.latest.value, decimals)} unit={vm.unit} className="font-numeric text-4xl font-bold leading-10 tracking-[-0.01em]" />
                <FlagChip flag={vm.latest.flag} />
              </View>
            ) : (
              <EmptyState body={t("history.none")} />
            )}
            {vm.points.length >= 2 && <Sparkline className="h-24" values={vm.points.map((p) => p.value)} band={band} grid now />}
            <Text className={NOTE}>
              {vm.ref ? t("history.guide", { source: t(`source.${vm.ref.src}` as "source.ada"), range: `${rangeText(vm.ref.low, vm.ref.high, decimals)} ${vm.unit}` }) : t("history.noGuide")}
            </Text>
            {vm.points.length > 0 && (
              <Group title={t("history.results")}>
                {[...vm.points].reverse().map((p) => (
                  <Row
                    key={p.panelId}
                    label={formatDay(p.day, DAY.full)}
                    href={`/labs/${p.panelId}`}
                    aside={
                      <View className="shrink-0 items-end gap-1">
                        <Text className="font-numeric text-[15px] font-bold leading-5 tabular-nums">
                          {valueText(p.value, decimals)} <Text className="text-xs font-medium text-muted-foreground">{vm.unit}</Text>
                        </Text>
                        <FlagChip flag={p.flag} />
                      </View>
                    }
                  />
                ))}
              </Group>
            )}
          </View>
        )
      }
    />
  );
}
