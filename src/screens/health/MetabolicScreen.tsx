// Metabolic health `/health/metabolic`: the watch's insulin resistance signal (WatchSignal), the markers from the latest
// fasting panel (each with the cut-off of the study that named it), Phenotypic Age against age and Pulse Age, the Google
// Health app's monthly trends as typed in, and the months laid beside the wearable's averages. Pulse-only; nothing here
// is a diagnosis.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import type { IndexResult } from "@/core/algorithms/metabolic";
import { DAY, formatDay, quantityText } from "@/lib/format";
import { markerLabel } from "@/lib/labs";
import { getMetabolic, MONTH_FIELDS, type MetabolicVM, type MonthRow } from "@/queries/metabolic";
import { trendLevelLabel, type TrendKind } from "@/queries/log";
import { BODY, Group, grouped, LEVEL_TONE, NOTE, Row, valueText } from "@/screens/labs/parts";
import { LoadError } from "@/screens/trends/parts";
import { useScreen } from "@/screens/useScreen";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { CAPTION, StatusChip, ValueUnit } from "@/ui/metrics/primitives";
import { Sparkline } from "@/ui/metrics/Sparkline";
import { push } from "@/ui/navigate";
import { DetailShell } from "@/ui/shells/DetailShell";
import { MORE_COLUMN } from "@/ui/shells/LinkList";
import { Text } from "@/ui/Text";
import { WatchSignal } from "./WatchSignal";

const BIG = "font-numeric text-4xl font-bold leading-10 tracking-[-0.01em]";
const MONTH: Intl.DateTimeFormatOptions = { month: "long", year: "numeric" };
const DECIMALS = { tyg: 2, tgHdl: 2, homaIr: 2, metsIr: 1 } as const;

function IndexCard({ r, history }: { r: IndexResult; history: { day: string; value: number }[] }) {
  const { t } = useTranslation("metabolic");
  const why = r.value != null ? null : r.missing.length ? t("missing", { markers: r.missing.map((k) => markerLabel(k)).join(", ") }) : r.need === "fasting" ? t("needFasting") : r.need === "bmi" ? t("needBmi") : null;
  const cutoff = r.key === "homaIr" ? t("cutoff.homaIr") : t(`cutoff.${r.key}`, { value: valueText(r.cutoff ?? 0, DECIMALS[r.key]) });
  return (
    <Card className="gap-2 p-4">
      <Text className="text-[15px] font-medium leading-[22px]">{t(`index.${r.key}`)}</Text>
      {r.value != null ? (
        <View className="flex-row items-center gap-3">
          <ValueUnit value={valueText(r.value, DECIMALS[r.key])} className={BIG} />
          {r.above !== null && <StatusChip tone={r.above ? "warning" : "optimal"}>{r.above ? t("above") : t("below")}</StatusChip>}
        </View>
      ) : (
        <Text className={BODY}>{why}</Text>
      )}
      {history.length >= 2 && <Sparkline className="h-12" values={history.map((h) => h.value)} band={r.cutoff != null ? { low: r.cutoff, high: r.cutoff } : null} now />}
      <Text className={NOTE}>{cutoff}</Text>
    </Card>
  );
}

function Pheno({ vm }: { vm: MetabolicVM }) {
  const { t } = useTranslation("metabolic");
  const p = vm.pheno;
  if (!p.value) {
    return (
      <Card className="gap-2 p-4">
        <Text className={BODY}>{t("pheno.missing", { markers: (p.missing ?? []).map((k) => markerLabel(k)).join(", ") })}</Text>
        <Text className={NOTE}>{t("pheno.about")}</Text>
      </Card>
    );
  }
  const d = p.value.delta;
  const years = valueText(Math.abs(d), 1);
  return (
    <Card className="gap-2 p-4">
      <ValueUnit value={valueText(p.value.value, 1)} unit={t("pheno.subtitle")} className={BIG} />
      <Text className={BODY}>{Math.abs(d) < 0.05 ? t("pheno.same") : d < 0 ? t("pheno.younger", { years }) : t("pheno.older", { years })}</Text>
      <Text className={NOTE}>{t("pheno.asOf", { date: formatDay(p.value.day, DAY.full) })}</Text>
      {p.value.panels > 1 && <Text className={NOTE}>{t("pheno.combined", { count: p.value.panels })}</Text>}
      {vm.pulseAge != null && <Text className={NOTE}>{t("pheno.pulseAge", { age: valueText(vm.pulseAge, 1) })}</Text>}
      <Text className={NOTE}>{t("pheno.about")}</Text>
    </Card>
  );
}

function monthLine(m: MonthRow, t: ReturnType<typeof useTranslation<"metabolic">>["t"]): string {
  if (!m.days) return t("months.noData");
  const parts = [
    m.steps != null && t("months.steps", { value: grouped(m.steps) }),
    m.sleepH != null && t("months.sleep", { value: valueText(m.sleepH, 1) }),
    m.rhr != null && t("months.rhr", { value: valueText(m.rhr, 0) }),
    m.hrv != null && t("months.hrv", { value: valueText(m.hrv, 0) }),
    m.vo2 != null && t("months.vo2", { value: valueText(m.vo2, 1) }),
    m.weight != null && quantityText(m.weight, "kg", "decimal1"),
    m.strain != null && t("months.strain", { value: valueText(m.strain, 0) }),
    m.alcoholDays > 0 && t("months.alcohol", { count: m.alcoholDays }),
  ];
  return parts.filter(Boolean).join(" · ");
}

function Compare({ vm, kind }: { vm: MetabolicVM; kind: TrendKind }) {
  const { t } = useTranslation("metabolic");
  const c = vm.compare[kind];
  if (!c.rows) return <Text className={NOTE}>{t("compare.need", { higher: c.higher, typical: c.typical })}</Text>;
  const fmt = (f: (typeof MONTH_FIELDS)[number], v: number | null) => (v == null ? "--" : f === "steps" ? grouped(v) : f === "weight" ? quantityText(v, "kg", "decimal1") : valueText(v, 1));
  return (
    <Card className="gap-2 p-4">
      <View className="flex-row">
        <Text className="flex-1" />
        <Text className={`w-24 text-right ${CAPTION}`}>{t("compare.higher")}</Text>
        <Text className={`w-24 text-right ${CAPTION}`}>{t("compare.typical")}</Text>
      </View>
      {c.rows.map((r) => (
        <View key={r.field} className="flex-row">
          <Text className="flex-1 text-[15px] leading-[22px]">{t(`compare.field.${r.field}`)}</Text>
          <Text className="w-24 text-right font-numeric text-[15px] tabular-nums">{fmt(r.field, r.higher)}</Text>
          <Text className="w-24 text-right font-numeric text-[15px] tabular-nums">{fmt(r.field, r.typical)}</Text>
        </View>
      ))}
      <Text className={NOTE}>{t("compare.note")}</Text>
    </Card>
  );
}

export function MetabolicScreen() {
  const { t } = useTranslation("metabolic");
  const { data: vm, error, reload } = useScreen(getMetabolic, ["metabolic"]);
  if (error && !vm) return <LoadError title={t("title")} reload={reload} />;
  const anyTrend = !!vm && (vm.trends.ir.length > 0 || vm.trends.bp.length > 0);
  return (
    <DetailShell
      title={t("title")}
      loading={!vm}
      primary={
        vm && (
          <View className={MORE_COLUMN}>
            <WatchSignal signal={vm.signal} />

            <Group title={t("ir.title")}>
              {vm.indices ? (
                <>
                  <Text className={NOTE}>{t("ir.from", { date: formatDay(vm.indices.day, DAY.full) })}</Text>
                  {vm.indices.results.map((r) => (
                    <IndexCard key={r.key} r={r} history={vm.history[r.key]} />
                  ))}
                </>
              ) : (
                <Card className="gap-3 p-4">
                  <Text className={BODY}>{t("ir.empty")}</Text>
                  <Button variant="secondary" onPress={() => push("/labs/add")}>
                    {t("ir.addPanel")}
                  </Button>
                </Card>
              )}
            </Group>

            <Group title={t("pheno.title")}>
              <Pheno vm={vm} />
            </Group>

            <Group title={t("trends.title")}>
              {(["ir", "bp"] as const).map((k) => (
                <Row
                  key={k}
                  label={t(`trends.${k}`)}
                  description={vm.trends[k][0] ? `${formatDay(vm.trends[k][0].month, MONTH)}${vm.trends[k][0].text ? ` · ${vm.trends[k][0].text}` : ""}` : t("trends.none")}
                  href={`/trend-log?kind=${k}`}
                  aside={vm.trends[k][0] && <StatusChip tone={LEVEL_TONE[vm.trends[k][0].level]}>{trendLevelLabel(vm.trends[k][0].level)}</StatusChip>}
                />
              ))}
            </Group>

            {anyTrend && (
              <Group title={t("months.title")}>
                <Text className={NOTE}>{t("months.intro")}</Text>
                {vm.months.map((m) => (
                  <Row
                    key={m.month}
                    label={formatDay(m.month, MONTH)}
                    description={monthLine(m, t)}
                    aside={
                      <View className="shrink-0 items-end gap-1">
                        {m.ir && <StatusChip tone={LEVEL_TONE[m.ir]}>{`${t("trends.ir")}: ${trendLevelLabel(m.ir)}`}</StatusChip>}
                        {m.bp && <StatusChip tone={LEVEL_TONE[m.bp]}>{`${t("trends.bp")}: ${trendLevelLabel(m.bp)}`}</StatusChip>}
                      </View>
                    }
                  />
                ))}
              </Group>
            )}

            {anyTrend && (
              <Group title={t("compare.title")}>
                {(["ir", "bp"] as const)
                  .filter((k) => vm.trends[k].length > 0)
                  .map((k) => (
                    <View key={k} className="gap-2">
                      <Text className={CAPTION}>{t(`trends.${k}`)}</Text>
                      <Compare vm={vm} kind={k} />
                    </View>
                  ))}
              </Group>
            )}
            <Text className={NOTE}>{t("disclaimer")}</Text>
          </View>
        )
      }
    />
  );
}
