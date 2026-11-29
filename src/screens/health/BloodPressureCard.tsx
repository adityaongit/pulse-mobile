// Health Monitor's blood pressure card: the day's latest reading (or the most recent one before it, with its date), the
// 30-day trend, the 30-day breakdown by category and the day's readings. The guideline table and the disclaimer sit
// behind the section's (i) (`bpInfo`).
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Circle, Group, Path } from "@shopify/react-native-skia";
import { i18n } from "@/i18n/config";
import { BP_CATEGORIES, type AhaCategory, type BloodPressureCategory, type BpGuideline, type EshCategory } from "@/core/scoring/bloodPressure";
import { formatDay, DAY } from "@/lib/format";
import { BP_TONE, type BloodPressurePoint, type BloodPressureSummary } from "@/queries/bloodPressure";
import { Card } from "@/ui/Card";
import { ChartFigure, DashedLine, PlotCanvas } from "@/ui/charts/ChartFrame";
import { linearScale, linePath, type Point } from "@/ui/charts/geometry";
import { StatusChip, ValueUnit } from "@/ui/metrics/primitives";
import type { InfoContent } from "@/ui/shells/InfoButton";
import { Text } from "@/ui/Text";
import type { TokenName } from "@/ui/palette";
import { useTheme } from "@/ui/theme";

const CATEGORY_DOT: Record<BloodPressureCategory, TokenName> = {
  optimal: "bp-normal",
  normal: "bp-normal",
  elevated: "bp-elevated",
  highNormal: "bp-elevated",
  stage1: "bp-stage-1",
  grade1: "bp-stage-1",
  isolatedSystolic: "bp-stage-1",
  stage2: "bp-stage-2",
  grade2: "bp-stage-2",
  crisis: "bp-crisis",
  grade3: "bp-crisis",
};

/** The 30-day breakdown's text colour by tone. */
const TONE_TEXT = { optimal: "text-optimal-text", warning: "text-warning-text", alert: "text-recovery-red-text" } as const;
const UNIT_MMHG = "mmHg";

const CHART_H = 140;
const PAD_X = 28;
const PAD_Y = 16;

/** Dual-value 30-day systolic and diastolic trend chart with 120 / 80 mmHg reference lines. */
function TrendPlot({ history }: { history: BloodPressurePoint[] }) {
  const { t } = useTranslation("health");
  const { c } = useTheme();

  const pointsWithData = history.filter((p) => p.systolic !== null && p.diastolic !== null);

  return (
    <ChartFigure summary={t("bloodPressure.trendPlotSummary")} height={CHART_H}>
      {({ width, height }) => {
        const plotW = width - PAD_X * 2;

        // Y range covers both systolic and diastolic with margin
        const allSys = pointsWithData.map((p) => p.systolic!);
        const allDia = pointsWithData.map((p) => p.diastolic!);
        const minY = Math.min(60, Math.min(...allDia) - 10);
        const maxY = Math.max(160, Math.max(...allSys) + 10);

        const scaleY = linearScale([minY, maxY], [height - PAD_Y, PAD_Y]);
        const stepX = plotW / (history.length - 1);
        const getX = (i: number) => PAD_X + i * stepX;

        // Build systolic and diastolic line segments
        const sysCoords: Point[] = [];
        const diaCoords: Point[] = [];
        history.forEach((p, i) => {
          const x = getX(i);
          sysCoords.push({ x, y: p.systolic });
          diaCoords.push({ x, y: p.diastolic });
        });

        const y120 = scaleY(120);
        const y80 = scaleY(80);

        return (
          <View className="relative" style={{ width, height }}>
            <PlotCanvas width={width} height={height}>
              {/* Threshold reference lines: 120 (sys) and 80 (dia) */}
              <DashedLine x1={PAD_X} y1={y120} x2={width - PAD_X} y2={y120} color={c["chart-grid"]} dash={[3, 4]} />
              <DashedLine x1={PAD_X} y1={y80} x2={width - PAD_X} y2={y80} color={c["chart-grid"]} dash={[3, 4]} />

              {/* Systolic line (rose) */}
              <Path
                path={linePath(
                  sysCoords.map((pt) => ({ x: pt.x, y: pt.y !== null ? scaleY(pt.y) : null })),
                )}
                style="stroke"
                strokeWidth={2}
                color={c["bp-systolic"]}
              />
              {/* Diastolic line (blue) */}
              <Path
                path={linePath(
                  diaCoords.map((pt) => ({ x: pt.x, y: pt.y !== null ? scaleY(pt.y) : null })),
                )}
                style="stroke"
                strokeWidth={2}
                color={c["bp-diastolic"]}
              />

              {/* Data point dots */}
              {history.map((p, i) => {
                if (p.systolic === null || p.diastolic === null || !p.category) return null;
                const cx = getX(i);
                const cySys = scaleY(p.systolic);
                const cyDia = scaleY(p.diastolic);
                const dotColor = c[CATEGORY_DOT[p.category]];
                return (
                  <Group key={p.day}>
                    <Circle cx={cx} cy={cySys} r={4} color={dotColor} />
                    <Circle cx={cx} cy={cySys} r={2} color={c.card} />
                    <Circle cx={cx} cy={cyDia} r={4} color={c["bp-diastolic"]} />
                    <Circle cx={cx} cy={cyDia} r={2} color={c.card} />
                  </Group>
                );
              })}
            </PlotCanvas>

            {/* Reference labels on the right gutter */}
            <Text
              style={{ position: "absolute", right: 2, top: y120 - 8 }}
              className="text-xs font-semibold text-muted-foreground"
            >
              120
            </Text>
            <Text
              style={{ position: "absolute", right: 2, top: y80 - 8 }}
              className="text-xs font-semibold text-muted-foreground"
            >
              80
            </Text>
          </View>
        );
      }}
    </ChartFigure>
  );
}

/** The guideline table (AHA/ACC or ESH, Settings › App) and the disclaimer: the section's (i). */
export function bpInfo(guideline: BpGuideline): InfoContent {
  return {
    get title() {
      return i18n.t("health:title.bloodPressure");
    },
    get body() {
      return <Guidelines guideline={guideline} />;
    },
  };
}

function Guidelines({ guideline }: { guideline: BpGuideline }) {
  const { t } = useTranslation("health");
  const { c } = useTheme();
  const esh = guideline === "esh";
  return (
    <View className="gap-3">
      <Text className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{esh ? t("bloodPressure.guidelinesEsh") : t("bloodPressure.guidelines")}</Text>
      <View>
        {BP_CATEGORIES[guideline].map((cat) => (
          <View key={cat} className="flex-row items-center justify-between gap-3 border-b border-border/50 py-1.5">
            <View className="flex-row items-center gap-2">
              <View className="size-2 rounded-full" style={{ backgroundColor: c[CATEGORY_DOT[cat]] }} />
              <Text className="text-sm font-semibold">{cat === "crisis" ? t("bloodPressure.category.hypertensiveCrisis") : t(`bloodPressure.category.${cat}`)}</Text>
            </View>
            <Text className="font-numeric text-sm text-muted-foreground">{esh ? t(`bloodPressure.stageRangeEsh.${cat as EshCategory}`) : t(`bloodPressure.stageRange.${cat as AhaCategory}`)}</Text>
          </View>
        ))}
      </View>
      <Text className="text-[15px] leading-[22px] text-foreground-body">{t("bloodPressure.disclaimer")}</Text>
    </View>
  );
}

export function BloodPressureCard({ summary, day }: { summary: BloodPressureSummary; day: string }) {
  const { t } = useTranslation(["health", "common"]);
  // No reading on the day: the most recent one before it, with its own date.
  const shown = summary.latest.value ?? summary.latestPrior;
  const onDay = !!summary.latest.value;
  const categoryLabel = (cat: BloodPressureCategory) => t(`bloodPressure.category.${cat}`);
  const totalInWindow = Object.values(summary.distribution).reduce((a, b) => a + (b ?? 0), 0);
  const hasTrend = summary.history.some((p) => p.systolic !== null && p.diastolic !== null);

  return (
    <Card className="gap-5 p-4">
      {shown && (
        <View className="gap-2">
          <View className="flex-row items-baseline justify-between">
            <ValueUnit
              value={`${shown.systolic}/${shown.diastolic}`}
              unit={UNIT_MMHG}
              className="font-numeric text-4xl font-bold leading-10 tracking-[-0.01em]"
              unitClassName="text-sm font-medium leading-5 text-foreground-secondary"
            />
            <StatusChip tone={BP_TONE[shown.category]} textClassName="text-xs font-bold">
              {categoryLabel(shown.category)}
            </StatusChip>
          </View>
          <Text className="text-xs font-medium leading-4 text-muted-foreground">
            {t("bloodPressure.readingMeta", { date: onDay && summary.isToday ? t("common:today") : formatDay(shown.day, DAY.short), time: shown.time })}
            {shown.bodyPosition ? ` · ${shown.bodyPosition}` : ""}
            {shown.measurementLocation ? ` · ${shown.measurementLocation}` : ""}
            {onDay && (summary.readings.length > 1 ? t("bloodPressure.readingsOnDay", { count: summary.readings.length }) : ` · ${t("bloodPressure.singleReading")}`)}
          </Text>
        </View>
      )}

      {hasTrend && (
        <View className="gap-2">
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-bold uppercase tracking-[0.08em] text-foreground-secondary">{t("title.trend30")}</Text>
            <View className="flex-row items-center gap-3">
              <View className="flex-row items-center gap-1">
                <View className="size-2 rounded-full bg-bp-systolic" />
                <Text className="text-xs font-semibold text-muted-foreground">{t("bloodPressure.systolic")}</Text>
              </View>
              <View className="flex-row items-center gap-1">
                <View className="size-2 rounded-full bg-bp-diastolic" />
                <Text className="text-xs font-semibold text-muted-foreground">{t("bloodPressure.diastolic")}</Text>
              </View>
            </View>
          </View>
          <TrendPlot history={summary.history} />
        </View>
      )}

      {totalInWindow > 0 && (
        <View className="gap-1.5 rounded-lg bg-secondary/30 p-2.5">
          <Text className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{t("bloodPressure.breakdown", { count: totalInWindow })}</Text>
          <View className="flex-row flex-wrap gap-2 pt-1">
            {BP_CATEGORIES[summary.guideline].map((cat) => {
              const n = summary.distribution[cat] ?? 0;
              return n > 0 ? (
                <Text key={cat} className={`text-xs font-medium ${TONE_TEXT[BP_TONE[cat]]}`}>
                  {`${n} ${categoryLabel(cat)}`}
                </Text>
              ) : null;
            })}
          </View>
        </View>
      )}

      {summary.readings.length > 1 && (
        <View className="gap-2 border-t border-border pt-3">
          <Text className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{t("bloodPressure.readingsOnDate", { date: formatDay(day, DAY.short) })}</Text>
          <View className="gap-1.5">
            {summary.readings.map((r) => (
              <View key={r.id} className="flex-row items-center justify-between py-1">
                <View className="flex-row items-center gap-2">
                  <Text className="font-numeric text-sm font-semibold">{r.time}</Text>
                  <Text className="font-numeric text-base font-bold text-foreground">
                    {`${r.systolic}/${r.diastolic} `}
                    <Text className="text-xs font-normal text-muted-foreground">{UNIT_MMHG}</Text>
                  </Text>
                </View>
                <StatusChip tone={BP_TONE[r.category]} textClassName="text-xs">
                  {categoryLabel(r.category)}
                </StatusChip>
              </View>
            ))}
          </View>
        </View>
      )}
    </Card>
  );
}
