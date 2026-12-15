// Blood pressure `/health/blood-pressure`: the watch's signal (WatchSignal), then with a cuff the latest home week by the
// guideline protocol (first day left out, morning and evening averaged), morning against evening over 30 days, 13 weekly
// averages and what moves the morning reading (one line without a cuff), and the Google Health app's monthly trend as
// typed in. Pulse-only; docs/algorithms/home-bp.md and watch-signals.md.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import type { HomeCategory } from "@/core/algorithms/homeBp";
import type { ChipTone } from "@/lib/bands";
import { DAY, formatDay } from "@/lib/format";
import { getHomeBp, type HomeBpVM } from "@/queries/homeBp";
import { trendLevelLabel } from "@/queries/log";
import { BODY, Group, LEVEL_TONE, NOTE, Row, valueText } from "@/screens/labs/parts";
import { LoadError } from "@/screens/trends/parts";
import { useScreen } from "@/screens/useScreen";
import { Card } from "@/ui/Card";
import { StatusChip, ValueUnit } from "@/ui/metrics/primitives";
import { Sparkline } from "@/ui/metrics/Sparkline";
import { DetailShell } from "@/ui/shells/DetailShell";
import { MORE_COLUMN } from "@/ui/shells/LinkList";
import { Text } from "@/ui/Text";
import { Drivers } from "./Drivers";
import { WatchSignal } from "./WatchSignal";

const BIG = "font-numeric text-4xl font-bold leading-10 tracking-[-0.01em]";
const MONTH: Intl.DateTimeFormatOptions = { month: "long", year: "numeric" };
export const HOME_TONE: Record<HomeCategory, ChipTone> = { normal: "optimal", below: "optimal", elevated: "warning", stage1: "warning", stage2: "alert", high: "alert" };
const r0 = (v: number) => valueText(v, 0);

function Week({ vm }: { vm: HomeBpVM }) {
  const { t } = useTranslation("bloodPressure");
  const w = vm.week;
  if (w.status !== "ok") {
    return (
      <Card className="gap-2 p-4">
        <Text className={BODY}>{w.days ? t("week.need", { days: w.days }) : t("week.none")}</Text>
        <Text className="mt-1 text-[15px] font-medium leading-[22px]">{t("week.howTitle")}</Text>
        <Text className={NOTE}>{t("week.how")}</Text>
      </Card>
    );
  }
  return (
    <Card className="gap-2 p-4">
      <View className="flex-row flex-wrap items-center gap-3">
        <ValueUnit value={`${r0(w.mean.sys)}/${r0(w.mean.dia)}`} unit="mmHg" className={BIG} />
        {vm.category && <StatusChip tone={HOME_TONE[vm.category]}>{t(`category.${vm.category}`)}</StatusChip>}
      </View>
      <Text className={BODY}>{t("week.range", { from: formatDay(w.from, DAY.short), to: formatDay(w.to, DAY.short), days: w.days, readings: w.readings })}</Text>
      {(["morning", "evening"] as const).map((s) =>
        w[s] ? (
          <Text key={s} className={BODY}>{`${t(`week.${s}`)}: ${t("week.pair", { sys: r0(w[s].sys), dia: r0(w[s].dia), count: w[s].n })}`}</Text>
        ) : null,
      )}
      <Text className={NOTE}>{t("week.leftOut", { day: formatDay(w.leftOut, DAY.short) })}</Text>
      <Text className={NOTE}>{t("week.threshold")}</Text>
      <Text className={NOTE}>{t(`guideline.${vm.guideline}`)}</Text>
    </Card>
  );
}

export function HomeBpScreen() {
  const { t } = useTranslation("bloodPressure");
  const { data: vm, error, reload } = useScreen(getHomeBp, ["homeBp"]);
  if (error && !vm) return <LoadError title={t("title")} reload={reload} />;
  const weekly = vm?.weekly ?? [];
  const latest = [...weekly].reverse().find((w) => w.n > 0);
  const trend = vm?.trends[0];
  return (
    <DetailShell
      title={t("title")}
      loading={!vm}
      primary={
        vm && (
          <View className={MORE_COLUMN}>
            <WatchSignal signal={vm.signal} />

            {vm.cuff ? (
              <>
                <Group title={t("week.title")}>
                  <Week vm={vm} />
                </Group>

                <Group title={t("sessions.title")}>
                  {(["morning", "evening"] as const).map((s) => {
                    const m = s === "morning" ? vm.morning30 : vm.evening30;
                    return <Row key={s} label={t(`week.${s}`)} description={m ? t("week.pair", { sys: r0(m.sys), dia: r0(m.dia), count: m.n }) : t("sessions.none")} />;
                  })}
                  <Text className={NOTE}>{t("sessions.note")}</Text>
                </Group>

                {weekly.filter((w) => w.n > 0).length >= 2 && (
                  <Group title={t("weekly.title")}>
                    <Card className="gap-2 p-4">
                      {latest && latest.sys != null && <Text className={BODY}>{t("weekly.latest", { sys: r0(latest.sys), dia: r0(latest.dia ?? 0) })}</Text>}
                      <Sparkline className="h-16" values={weekly.map((w) => w.sys)} band={{ low: 90, high: 135 }} grid />
                      <Text className={NOTE}>{t("weekly.note")}</Text>
                    </Card>
                  </Group>
                )}

                {vm.drivers.length > 0 && <Drivers title={t("drivers.title")} intro={t("drivers.intro")} drivers={vm.drivers} unit="mmHg" />}
              </>
            ) : (
              <Row label={t("cuff.none")} description={t("cuff.how")} />
            )}

            <Group title={t("trend.title")}>
              <Row
                label={trend ? formatDay(trend.month, MONTH) : t("trend.none")}
                description={trend?.text ?? null}
                href="/trend-log?kind=bp"
                aside={trend && <StatusChip tone={LEVEL_TONE[trend.level]}>{trendLevelLabel(trend.level)}</StatusChip>}
              />
            </Group>

            {vm.derived90 > 0 && <Text className={NOTE}>{t("derived", { count: vm.derived90 })}</Text>}
            <Text className={NOTE}>{t("disclaimer")}</Text>
          </View>
        )
      }
    />
  );
}
