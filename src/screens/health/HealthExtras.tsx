// The Health tab's Pulse-only cards, after the hub's own: Metabolic health once there is a panel, a trend or a full day on
// the watch, blood pressure once there is a cuff reading or such a day (its signal's level, and the days the next one has
// and needs), glucose once there is a reading, Strength once sets are logged, Blood work always (it is the way in). Each
// links to its page.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { DAY, formatDay } from "@/lib/format";
import { getCycleNote } from "@/queries/cycle";
import { getHealthExtras } from "@/queries/healthExtras";
import { getStrength } from "@/queries/strength";
import { getSignalLevels } from "@/queries/watchSignals";
import { muscleName } from "@/lib/exercises";
import { loadText } from "@/screens/strength/parts";
import { TIRED_BELOW } from "@/screens/strength/StrengthScreen";
import { BODY, LEVEL_TONE, NOTE, valueText } from "@/screens/labs/parts";
import { HOME_TONE } from "./HomeBpScreen";
import { SignalLine } from "./WatchSignal";
import { useScreen } from "@/screens/useScreen";
import { LABEL, StatusChip, ValueUnit } from "@/ui/metrics/primitives";
import { SectionShell } from "@/ui/shells/SectionShell";
import { Text } from "@/ui/Text";

const TILE = "font-numeric text-4xl leading-10 font-bold tracking-[-0.01em]";

export function HealthExtras() {
  const { t } = useTranslation("metabolic");
  const { t: tl } = useTranslation("labs");
  const { t: tb } = useTranslation("bloodPressure");
  const { t: tg } = useTranslation("glucose");
  const { t: tc } = useTranslation("cycle");
  const { data } = useScreen(getHealthExtras, ["healthExtras"]);
  const { data: signals } = useScreen(getSignalLevels, ["signalLevels"]);
  const { t: tw } = useTranslation("watchSignals");
  const { t: ts } = useTranslation("strength");
  const { data: cycle } = useScreen(getCycleNote, ["cycleNote"]);
  const { data: strength } = useScreen(getStrength, ["strength"]);
  if (!data) return null;
  const tired = strength?.muscles.filter((x) => x.freshness != null && x.freshness < TIRED_BELOW).sort((a, b) => a.freshness! - b.freshness!) ?? [];
  const m = data.metabolic;
  const hasMetabolic = !!m.pheno || !!m.tyg || !!m.irTrend || !!signals?.ir;
  return (
    <>
      {hasMetabolic && (
        <SectionShell variant="card" title={t("title")} info={false} href="/health/metabolic">
          <View className="gap-3">
            {(m.pheno || m.tyg) && (
              <View className="flex-row flex-wrap gap-6">
                {m.pheno && (
                  <View className="gap-1">
                    <Text className={LABEL}>{t("card.pheno")}</Text>
                    <ValueUnit value={valueText(m.pheno.value, 1)} className={TILE} />
                  </View>
                )}
                {m.tyg && (
                  <View className="gap-1">
                    <Text className={LABEL}>{t("index.tyg")}</Text>
                    <ValueUnit value={valueText(m.tyg.value, 2)} className={TILE} />
                  </View>
                )}
              </View>
            )}
            {signals?.ir && <SignalLine kind="ir" signal={signals.ir} />}
            {m.irTrend && (
              <View className="gap-1">
                <Text className={LABEL}>{t("card.irTrend")}</Text>
                <StatusChip tone={LEVEL_TONE[m.irTrend.level]}>{`${formatDay(m.irTrend.month, { month: "short", year: "numeric" })} · ${m.irTrend.label}`}</StatusChip>
              </View>
            )}
          </View>
        </SectionShell>
      )}
      {(data.homeBp || signals?.bp) && (
        <SectionShell variant="card" title={data.homeBp ? tb("card.title") : tw("title.bp")} info={false} href="/health/blood-pressure">
          <View className="gap-3">
            {data.homeBp &&
              ("sys" in data.homeBp ? (
                <View className="gap-2">
                  <ValueUnit value={`${data.homeBp.sys}/${data.homeBp.dia}`} unit="mmHg" className={TILE} />
                  <View className="flex-row">
                    <StatusChip tone={HOME_TONE[data.homeBp.category]}>{tb(`category.${data.homeBp.category}`)}</StatusChip>
                  </View>
                </View>
              ) : (
                <Text className={BODY}>{data.homeBp.need ? tb("card.need", { days: data.homeBp.need }) : tb("card.none")}</Text>
              ))}
            {signals?.bp && <SignalLine kind="bp" signal={signals.bp} titled={!data.homeBp} />}
          </View>
        </SectionShell>
      )}
      {cycle && (
        <SectionShell variant="card" title={tc("title")} info={false} href="/health/cycle">
          {cycle.day != null ? (
            <View className="gap-1">
              <ValueUnit value={tc("card.day", { day: cycle.day })} className={TILE} />
              {cycle.phase && (
                <View className="flex-row">
                  <StatusChip tone="neutral">{tc(`phase.${cycle.phase}`)}</StatusChip>
                </View>
              )}
              {cycle.next && <Text className={NOTE}>{tc("card.next", { date: formatDay(cycle.next.day, DAY.short) })}</Text>}
            </View>
          ) : (
            <Text className={BODY}>{tc("today.noRecent")}</Text>
          )}
        </SectionShell>
      )}
      {data.glucose && (
        <SectionShell variant="card" title={tg("card.title")} info={false} href="/health/glucose">
          {data.glucose.kind === "cgm" ? (
            <Text className={BODY}>{tg("card.cgm", { value: valueText(data.glucose.mean, 0), share: `${valueText(data.glucose.inRange * 100, 0)} %`, days: data.glucose.days })}</Text>
          ) : (
            <View className="gap-1">
              <Text className={BODY}>{tg("card.spot", { count: data.glucose.count })}</Text>
              {data.glucose.fasting != null && <Text className={NOTE}>{tg("card.fasting", { value: valueText(data.glucose.fasting, 0) })}</Text>}
            </View>
          )}
        </SectionShell>
      )}
      {strength?.any && (
        <SectionShell variant="card" title={ts("page.title")} info={false} href="/strength/history">
          <View className="gap-1">
            <Text className={BODY}>{ts("page.last28", { count: strength.last28.sessions, load: loadText(strength.last28.load) })}</Text>
            <Text className={NOTE}>{tired.length ? ts("page.tired", { muscles: tired.slice(0, 4).map((x) => muscleName(x.muscle)).join(", ") }) : ts("page.allFresh")}</Text>
          </View>
        </SectionShell>
      )}
      <SectionShell variant="card" title={tl("title")} info={false} href="/labs">
        {data.labs.latestDay ? (
          <View className="gap-1">
            <Text className={LABEL}>{tl("history.latest")}</Text>
            <Text className="text-[15px] leading-[22px]">{formatDay(data.labs.latestDay, DAY.full)}</Text>
            <Text className={NOTE}>{tl("list.count", { count: data.labs.count })}</Text>
          </View>
        ) : (
          <Text className={BODY}>{t("card.empty")}</Text>
        )}
      </SectionShell>
    </>
  );
}
