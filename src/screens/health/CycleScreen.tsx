// Cycle `/health/cycle`: today's cycle day and phase with the next period's window, the person's cycle statistics, each
// phase's usual wearable values from earlier cycles beside last night, and the recent cycles. Female profiles only.
// Pulse-only; docs/algorithms/cycle.md.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import type { Phase } from "@/core/algorithms/cycle";
import { DAY, formatDay } from "@/lib/format";
import { CYCLE_METRICS, getCycle, PHASES, type CycleMetric, type CycleVM } from "@/queries/cycle";
import { BODY, Group, NOTE, Row, valueText } from "@/screens/labs/parts";
import { LoadError } from "@/screens/trends/parts";
import { useScreen } from "@/screens/useScreen";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { StatusChip, ValueUnit } from "@/ui/metrics/primitives";
import { push } from "@/ui/navigate";
import { DetailShell } from "@/ui/shells/DetailShell";
import { MORE_COLUMN } from "@/ui/shells/LinkList";
import { Text } from "@/ui/Text";

const BIG = "font-numeric text-4xl font-bold leading-10 tracking-[-0.01em]";
const DECIMALS: Record<CycleMetric, number> = { rhr: 0, hrv: 0, temp: 2, resp: 1, recovery: 0, sleep: 0 };

/** A metric's value with its unit; skin temperature as a signed difference from the baseline. */
export function metricText(m: CycleMetric, v: number, unit: string) {
  const n = valueText(m === "temp" ? Math.abs(v) : v, DECIMALS[m]);
  const sign = m === "temp" ? (v > 0 ? "+" : v < 0 ? "−" : "") : "";
  return unit === "%" ? `${n} %` : `${sign}${n} ${unit}`;
}

function Today({ vm }: { vm: CycleVM }) {
  const { t } = useTranslation("cycle");
  const c = vm.current;
  if (!c) {
    return (
      <Card className="gap-2 p-4">
        <Text className={BODY}>{vm.periods ? t("today.noRecent") : t("card.none")}</Text>
      </Card>
    );
  }
  const source = c.phase === "menstrual" ? null : !c.ovulation ? t("today.needSign") : c.ovulation.from === "lh" ? t("today.fromLh") : c.ovulation.from === "temperature" ? t("today.fromTemp") : t("today.fromCounted");
  return (
    <Card className="gap-2 p-4">
      <View className="flex-row flex-wrap items-center gap-3">
        <ValueUnit value={t("today.day", { day: c.day })} className={BIG} />
        <StatusChip tone="neutral">{c.phase ? t(`phase.${c.phase}`) : t("phase.unknown")}</StatusChip>
      </View>
      <Text className={BODY}>{t("today.started", { date: formatDay(c.start, DAY.full) })}</Text>
      {vm.prediction ? (
        <>
          <Text className={BODY}>{t("today.next", { date: formatDay(vm.prediction.day, DAY.full) })}</Text>
          {vm.prediction.early !== vm.prediction.late && <Text className={NOTE}>{t("today.range", { early: formatDay(vm.prediction.early, DAY.short), late: formatDay(vm.prediction.late, DAY.short) })}</Text>}
          {vm.late > 0 && <Text className={BODY}>{t("today.late", { count: vm.late })}</Text>}
        </>
      ) : (
        <Text className={NOTE}>{t("today.predictNeed", { count: vm.completed })}</Text>
      )}
      {!!source && <Text className={NOTE}>{source}</Text>}
    </Card>
  );
}

function Norms({ vm }: { vm: CycleVM }) {
  const { t } = useTranslation("cycle");
  const shown = CYCLE_METRICS.filter((m) => PHASES.some((p) => vm.norms[m][p]));
  if (!shown.length) return <Text className={NOTE}>{vm.completed >= 2 ? t("norms.need") : t("norms.none")}</Text>;
  const phase = vm.current?.phase ?? null;
  return (
    <>
      <Text className={NOTE}>{t("norms.intro")}</Text>
      {shown.map((m) => {
        const unit = t(`norms.unit.${m}`);
        const line = PHASES.flatMap((p: Phase) => {
          const n = vm.norms[m][p];
          return n ? [`${t(`phaseShort.${p}`)} ${metricText(m, n.mean, unit)}`] : [];
        }).join(" · ");
        const today = vm.todayValues[m];
        return (
          <Row
            key={m}
            label={t(`norms.metric.${m}`)}
            description={line}
            aside={today != null ? <StatusChip tone="neutral">{t("norms.lastNight", { value: metricText(m, today, unit) })}</StatusChip> : null}
          />
        );
      })}
      {phase && <Text className={NOTE}>{t("norms.note")}</Text>}
      <Text className={NOTE}>{t("norms.need")}</Text>
    </>
  );
}

export function CycleScreen() {
  const { t } = useTranslation("cycle");
  const { data: vm, error, reload } = useScreen(getCycle, ["cycle"]);
  if (error && !vm) return <LoadError title={t("title")} reload={reload} />;
  return (
    <DetailShell
      title={t("title")}
      loading={!vm}
      primary={
        vm &&
        (!vm.show ? (
          <Card className="p-4">
            <Text className={BODY}>{t("notShown")}</Text>
          </Card>
        ) : (
          <View className={MORE_COLUMN}>
            <Group title={t("today.title")}>
              <Today vm={vm} />
              <View className="flex-row flex-wrap gap-2">
                <Button variant="secondary" size="sm" onPress={() => push("/log?kind=period")}>
                  {t("today.logPeriod")}
                </Button>
                <Button variant="outline" size="sm" onPress={() => push("/log?kind=ovulation")}>
                  {t("today.logTest")}
                </Button>
              </View>
            </Group>

            <Group title={t("stats.title")}>
              {vm.stats ? (
                <>
                  <Row label={t("stats.length")} description={t("stats.lengthValue", { median: valueText(vm.stats.median, 1), low: valueText(vm.stats.p25, 1), high: valueText(vm.stats.p75, 1) })} />
                  <Row label={t("stats.period")} description={t("stats.periodValue", { days: valueText(vm.stats.periodMedian, 1) })} />
                  <Text className={NOTE}>{t("stats.count", { count: vm.stats.n })}</Text>
                  <Text className={NOTE}>{vm.luteal.own ? t("stats.lutealOwn", { days: vm.luteal.days }) : t("stats.lutealDefault", { days: vm.luteal.days })}</Text>
                  <Text className={NOTE}>{t("stats.figo")}</Text>
                </>
              ) : (
                <Text className={NOTE}>{t("stats.none")}</Text>
              )}
            </Group>

            {vm.periods > 0 && (
              <Group title={t("norms.title")}>
                <Norms vm={vm} />
              </Group>
            )}

            {vm.cycles.length > 0 && (
              <Group title={t("history.title")}>
                {vm.cycles.map((c, i) => {
                  const running = i === 0 && c.length == null;
                  return (
                    <Row
                      key={c.start}
                      label={formatDay(c.start, DAY.full)}
                      description={[
                        running && vm.current ? t("history.runningLine", { days: vm.current.day, period: c.periodDays }) : c.length != null ? t("history.line", { days: c.length, period: c.periodDays }) : null,
                        c.ovulation && t(`history.ovulation.${c.ovulation.from}`, { date: formatDay(c.ovulation.day, DAY.short) }),
                      ]
                        .filter(Boolean)
                        .join("\n")}
                      aside={running ? <StatusChip tone="neutral">{t("history.running")}</StatusChip> : !c.counted ? <StatusChip tone="neutral">{t("history.outside")}</StatusChip> : null}
                    />
                  );
                })}
                {vm.cycles.some((c) => c.length != null && !c.counted) && <Text className={NOTE}>{t("history.outsideNote")}</Text>}
              </Group>
            )}

            <Text className={NOTE}>{t("disclaimer")}</Text>
          </View>
        ))
      }
    />
  );
}
