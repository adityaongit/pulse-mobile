// Energy Bank's summary, shared by Home's card and the detail page's hero: the level on its meter, where the day started,
// the day's chart (Home only) and what was charged and drained.
import { useMemo } from "react";
import { View } from "react-native";
import { Trans, useTranslation } from "react-i18next";
import { clock, formatValue } from "@/lib/format";
import type { EnergyBankVM } from "@/queries/types";
import { EnergyBankChart } from "@/ui/charts/EnergyBankChart";
import { SECONDARY_ROW } from "@/ui/Card";
import { cn } from "@/ui/cn";
import { CAPTION, LABEL } from "@/ui/metrics/primitives";
import { TickScale } from "@/ui/metrics/TickScale";
import { Text } from "@/ui/Text";
import { energySeries } from "../_lib/view";

const NUM = <Text className="font-numeric tabular-nums" />;

/** `fill`: grow to the card's height (Home, beside Tonight's sleep), the stats at the foot. */
export function EnergySummary({ eb, timeZone, chart, fill }: { eb: EnergyBankVM; timeZone: string; chart?: boolean; fill?: boolean }) {
  const { t } = useTranslation("home");
  const series = useMemo(() => ({ value: energySeries(eb), reason: null, provisional: false }), [eb]);
  return (
    <View className={cn("gap-4", fill && "flex-1")}>
      <View className="gap-1.5">
        <TickScale variant="meter" label={t("energy.label")} metric={{ value: eb.current, reason: null, provisional: false }} min={0} max={100} format="int" unit="%" />
        <Text className={CAPTION}>
          <Trans t={t} i18nKey="energy.wokeAt" values={{ time: clock(eb.startAt, timeZone), level: formatValue("int", eb.startLevel) }} components={{ t: NUM }} />
        </Text>
      </View>
      {chart && <EnergyBankChart data={series} />}
      <View className={cn("flex-row gap-3", fill && "mt-auto")}>
        <MiniStat label={t("energy.charged")} value={`${formatValue("signedInt", eb.charged)}%`} className="text-optimal-text" />
        <MiniStat label={t("energy.drained")} value={`${formatValue("signedInt", -Math.abs(eb.drained))}%`} className="text-warning-text" />
      </View>
    </View>
  );
}

function MiniStat({ label, value, className }: { label: string; value: string; className: string }) {
  return (
    <View className={cn(SECONDARY_ROW, "flex-1 p-3")}>
      <Text className={cn(LABEL, "text-muted-foreground")}>{label}</Text>
      <Text className={cn("mt-1 font-numeric text-xl font-bold leading-6 tabular-nums", className)}>{value}</Text>
    </View>
  );
}
