// Glucose `/health/glucose`: with a continuous monitor, the last 14 days (average, GMI, variability, time in ranges, the
// day's shape), each logged meal's response and what moves the daily average; with a meter, readings by their relation
// to a meal. Pulse-only; docs/algorithms/glucose.md.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import type { RangeShares } from "@/core/algorithms/glucose";
import { DAY, formatDay } from "@/lib/format";
import { getGlucose, type GlucoseVM, type MeanN } from "@/queries/glucose";
import { BODY, Group, grouped, NOTE, Row, valueText } from "@/screens/labs/parts";
import { LoadError } from "@/screens/trends/parts";
import { useScreen } from "@/screens/useScreen";
import { Card } from "@/ui/Card";
import { cn } from "@/ui/cn";
import { CAPTION, StatusChip, ValueUnit } from "@/ui/metrics/primitives";
import { Sparkline } from "@/ui/metrics/Sparkline";
import { DetailShell } from "@/ui/shells/DetailShell";
import { MORE_COLUMN } from "@/ui/shells/LinkList";
import { Text } from "@/ui/Text";
import { Drivers } from "./Drivers";

const BIG = "font-numeric text-4xl font-bold leading-10 tracking-[-0.01em]";
const pct = (share: number) => `${valueText(share * 100, 0)} %`;
const r0 = (v: number) => valueText(v, 0);
/** A change with its sign: "+24", "−3", "0". */
export const signedMgdl = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${valueText(Math.abs(v), 0)}`;

/** The ranges as one bar, highest on the left, with a legend row each. */
const BANDS: { key: Exclude<keyof RangeShares, "inRange" | "tight">; cls: string }[] = [
  { key: "veryHigh", cls: "bg-recovery-red" },
  { key: "high", cls: "bg-warning" },
  { key: "low", cls: "bg-warning" },
  { key: "veryLow", cls: "bg-recovery-red" },
];

function Ranges({ r }: { r: RangeShares }) {
  const { t } = useTranslation("glucose");
  const parts = [BANDS[0], BANDS[1], { key: "inRange" as const, cls: "bg-optimal" }, BANDS[2], BANDS[3]];
  return (
    <Card className="gap-3 p-4">
      <View accessibilityElementsHidden className="h-3 flex-row overflow-hidden rounded-full bg-foreground/10">
        {parts.map((p) => (r[p.key] > 0 ? <View key={p.key} className={cn("h-full", p.cls)} style={{ width: `${r[p.key] * 100}%` }} /> : null))}
      </View>
      {parts.map((p) => (
        <View key={p.key} className="gap-0.5">
          <View className="flex-row items-center gap-2">
            <View className={cn("size-2.5 rounded-full", p.cls)} />
            <Text className="flex-1 text-[15px] leading-[22px]">{t(`ranges.${p.key}`)}</Text>
            <Text className="font-numeric text-[15px] tabular-nums">{pct(r[p.key])}</Text>
          </View>
          {p.key === "inRange" && (
            <View className="flex-row items-center gap-2 pl-[18px]">
              <Text className={cn("flex-1", NOTE)}>{t("ranges.tight")}</Text>
              <Text className={cn("font-numeric tabular-nums", NOTE)}>{pct(r.tight)}</Text>
            </View>
          )}
        </View>
      ))}
      <Text className={NOTE}>{t("ranges.note")}</Text>
    </Card>
  );
}

function Summary({ cgm }: { cgm: NonNullable<GlucoseVM["cgm"]> }) {
  const { t } = useTranslation("glucose");
  const s = cgm.summary;
  return (
    <Card className="gap-2 p-4">
      <Text className={CAPTION}>{t("summary.average")}</Text>
      <ValueUnit value={r0(s.mean)} unit="mg/dL" className={BIG} />
      <Text className={BODY}>{t("summary.days", { days: s.days, coverage: pct(s.coverage) })}</Text>
      {s.gmi != null ? <Text className={BODY}>{t("summary.gmi", { value: valueText(s.gmi, 1) })}</Text> : <Text className={BODY}>{t("summary.gmiNeed", { days: s.days })}</Text>}
      <Text className={NOTE}>{t("summary.gmiNote")}</Text>
      <View className="flex-row flex-wrap items-center gap-2">
        <Text className={BODY}>{t("summary.cv", { value: valueText(s.cv, 0) })}</Text>
        <StatusChip tone={s.cv <= 36 ? "optimal" : "warning"}>{s.cv <= 36 ? "≤ 36 %" : "> 36 %"}</StatusChip>
      </View>
      <Text className={NOTE}>{t("summary.cvNote")}</Text>
      {s.overnightMean != null && <Text className={BODY}>{t("summary.overnight", { value: r0(s.overnightMean) })}</Text>}
      {!s.sufficient && <Text className={NOTE}>{t("summary.short")}</Text>}
    </Card>
  );
}

function Spot({ spot }: { spot: NonNullable<GlucoseVM["spot"]> }) {
  const { t } = useTranslation("glucose");
  const line = (m: MeanN) => (m ? t("spot.mean", { value: r0(m.mean), count: m.n }) : t("spot.none"));
  return (
    <Group title={t("spot.title")}>
      <Row label={t("spot.fasting")} description={line(spot.fasting)} />
      <Row label={t("spot.beforeMeal")} description={line(spot.beforeMeal)} />
      <Row label={t("spot.afterMeal")} description={line(spot.afterMeal)} />
      <Text className={CAPTION}>{t("spot.recent")}</Text>
      {spot.recent.map((r) => (
        <Row
          key={r.id}
          label={`${r0(r.mgdl)} mg/dL`}
          description={[`${formatDay(r.day, DAY.short)} ${r.time}`, r.relation && r.relation in RELATION && t(`spot.relation.${r.relation as keyof typeof RELATION}`)].filter(Boolean).join(" · ")}
        />
      ))}
      <Text className={NOTE}>{t("spot.note")}</Text>
    </Group>
  );
}
const RELATION = { FASTING: 1, BEFORE_MEAL: 1, AFTER_MEAL: 1, GENERAL: 1 } as const;

export function GlucoseScreen() {
  const { t } = useTranslation("glucose");
  const { data: vm, error, reload } = useScreen(getGlucose, ["glucose"]);
  if (error && !vm) return <LoadError title={t("title")} reload={reload} />;
  return (
    <DetailShell
      title={t("title")}
      loading={!vm}
      primary={
        vm && (
          <View className={MORE_COLUMN}>
            {vm.kind === "none" && (
              <Card className="p-4">
                <Text className={BODY}>{t("empty")}</Text>
              </Card>
            )}

            {vm.cgm && (
              <>
                <Group title={t("summary.title")}>
                  <Summary cgm={vm.cgm} />
                </Group>
                <Group title={t("ranges.title")}>
                  <Ranges r={vm.cgm.summary.ranges} />
                </Group>
                <Group title={t("shape.title")}>
                  <Card className="gap-2 p-4">
                    <Sparkline className="h-16" values={vm.cgm.profile.map((h) => h?.p50 ?? null)} band={{ low: 70, high: 140 }} grid />
                    <Text className={NOTE}>{t("shape.note")}</Text>
                    {vm.cgm.days.length >= 2 && (
                      <>
                        <Text className={cn("mt-2", CAPTION)}>{t("shape.days")}</Text>
                        <Sparkline className="h-12" values={vm.cgm.days.map((d) => d.mean)} band={{ low: 70, high: 140 }} now />
                      </>
                    )}
                  </Card>
                </Group>
              </>
            )}

            {vm.kind === "cgm" && (
              <Group title={t("meals.title")}>
                <Text className={NOTE}>{t("meals.intro")}</Text>
                {vm.meals.length ? (
                  vm.meals.map((m) => (
                    <Row
                      key={m.ts}
                      label={[m.foods.join(", ") || t("meals.unnamed"), m.carbs != null && t("meals.carbs", { grams: r0(m.carbs) })].filter(Boolean).join(" · ")}
                      description={[
                        t("meals.line", { day: formatDay(m.day, DAY.short), time: m.time, peak: r0(m.response.peak), minutes: m.response.minutesToPeak, area: grouped(Math.round(m.response.iauc)) }),
                        m.response.overlapped && t("meals.overlapped"),
                      ]
                        .filter(Boolean)
                        .join("\n")}
                      aside={<StatusChip tone="neutral">{t("meals.rise", { value: signedMgdl(m.response.rise) })}</StatusChip>}
                    />
                  ))
                ) : (
                  <Text className={BODY}>{t("meals.none")}</Text>
                )}
              </Group>
            )}

            {vm.spot && <Spot spot={vm.spot} />}
            {vm.kind === "spot" && <Text className={NOTE}>{t("meals.noSensor")}</Text>}

            {vm.drivers.length > 0 && <Drivers title={t("drivers.title")} intro={t("drivers.intro")} drivers={vm.drivers} unit="mg/dL" />}

            {vm.kind !== "none" && <Text className={NOTE}>{t("disclaimer")}</Text>}
          </View>
        )
      }
    />
  );
}
