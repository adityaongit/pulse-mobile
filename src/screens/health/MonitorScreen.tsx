// Health Monitor `/health/monitor` for `d` (spec §7.8). Ported from pulse src/app/(app)/health/monitor/page.tsx and
// loading.tsx (the skeleton shows while the query runs). Since 2026-12-06 it also holds heart rate, as WHOOP's Health
// Monitor does: the hero is the live (or latest) heart rate, and the day's chart and time in zones follow last night's
// vitals. The old `/health/heart-rate` page redirects here. The web's poll of `/heart-rate` is the app's live ticker
// (src/state/liveHr.tsx, halo's): it reads Health Connect every minute, and when a read moved the samples
// (`liveVersion`) this screen re-reads today's heart rate (only that query, not the vitals).
import { Children, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import { useFocusEffect } from "expo-router";
import { CircleAlert } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n/config";
import { metricLabel } from "@/lib/metricLabels";
import { reasonCopy } from "@/lib/reasons";
import { dayHref, metricHref } from "@/lib/url";
import { InfoButton } from "@/ui/shells/InfoButton";
import { getHeartRate, getMonitor } from "@/queries/health";
import type { HeartRateVM, MonitorVM } from "@/queries/types";
import { refreshLiveHr, useLiveHr } from "@/state/liveHr";
import { IntradayHrChart, IntradayHrChartSkeleton } from "@/ui/charts/IntradayHrChart";
import { ZoneBars } from "@/ui/charts/ZoneBars";
import { cardInfo } from "@/ui/shells/cardInfo";
import { Card } from "@/ui/Card";
import { cn } from "@/ui/cn";
import { Icon } from "@/ui/Icon";
import { KeyStatRow, KeyStatRowSkeleton } from "@/ui/metrics/KeyStatRow";
import { StatusChip } from "@/ui/metrics/primitives";
import { DetailShell } from "@/ui/shells/DetailShell";
import { SectionShell } from "@/ui/shells/SectionShell";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";
import { STAT_ICON, zoneBars } from "../_lib/view";
import { useDayScreen } from "./day";
import { ErrorView } from "./ErrorView";
import { HeartRateHero, HeartRateHeroSkeleton } from "./HeartRateHero";
import { HeartRhythm } from "./HeartRhythm";
import { MONITOR_INFO } from "./info";
import { VitalTiles, VitalTilesSkeleton } from "./VitalTiles";
import { BloodPressureCard, bpInfo } from "./BloodPressureCard";
import { TextLink } from "./CardButton";
import { CycleNote } from "./CycleNote";
import { vitalHref } from "./vitals";

const CHIP = {
  within: { tone: "optimal", key: "monitor.within" },
  out: { tone: "warning", key: "monitor.out" },
  illness: { tone: "alert", key: "monitor.out" },
} as const;

/** The web's `divide-y divide-border`. */
function Divided({ children }: { children: ReactNode }) {
  return (
    <View>
      {Children.toArray(children).map((c, i) => (
        <View key={i} className={cn(i > 0 && "border-t border-border")}>
          {c}
        </View>
      ))}
    </View>
  );
}

function Measurements({ rows, at }: { rows: MonitorVM["measurements"]; at: (href: string) => string }) {
  const { t } = useTranslation("health");
  return (
    <Card className="gap-0 px-4 py-1">
      <Divided>
        {rows.map((m) => (
          <KeyStatRow
            key={m.key}
            variant="row"
            icon={STAT_ICON[m.key] ? <Icon icon={STAT_ICON[m.key]} size={20} tone="muted-foreground" /> : undefined}
            label={m.label}
            caption={m.caption}
            metric={m.metric}
            unit={m.unit}
            format={m.format}
            average={m.average}
            averageLabel={t("monitor.priorAverage")}
            sd={m.sd}
            direction="neutral"
            href={at(metricHref(m.key))}
          />
        ))}
      </Divided>
    </Card>
  );
}

/** "4/5 metrics within range" over last night's tiles; without a count, only why. */
function Count({ count }: { count: MonitorVM["count"] }) {
  const { t } = useTranslation("health");
  const v = count.value;
  if (!v) return <Text className="text-[15px] leading-[22px] text-foreground-secondary">{reasonCopy(count.reason).long}</Text>;
  const chip = CHIP[v.status];
  return (
    <View className="flex-row items-center gap-3">
      {/* One sentence for a screen reader; the parts are hidden from it. */}
      <View accessible accessibilityLabel={t("monitor.countAria", { inRange: v.inRange, total: v.total })} className="min-w-0 flex-1 flex-row items-baseline gap-2">
        <Text accessibilityElementsHidden className="font-numeric text-2xl font-bold leading-7 tabular-nums">
          {v.inRange}
          <Text className="text-base text-foreground-secondary">/{v.total}</Text>
        </Text>
        <Text accessibilityElementsHidden numberOfLines={1} className="shrink text-xs font-bold uppercase leading-4 tracking-[0.1em] text-foreground-secondary">
          {t("monitor.metricsWithin")}
        </Text>
      </View>
      <StatusChip tone={chip.tone}>{t(chip.key)}</StatusChip>
    </View>
  );
}

/**
 * Today: a live read as the screen comes into focus, and a re-read of the day's heart rate whenever the ticker brought
 * new samples. Returns the time of the last live read (or of opening), which "2 minutes ago" is measured from.
 */
function useLiveDay(isToday: boolean, reload: () => void) {
  const { liveHr, liveVersion } = useLiveHr();
  const [opened] = useState(() => Date.now());
  const seen = useRef(liveVersion);
  useEffect(() => {
    if (!isToday || seen.current === liveVersion) return;
    seen.current = liveVersion;
    reload();
  }, [isToday, liveVersion, reload]);
  useFocusEffect(
    useCallback(() => {
      if (isToday) void refreshLiveHr();
    }, [isToday]),
  );
  return liveHr.updatedAt ?? opened;
}

/** The day's chart and time in zones; nothing on a day without a reading (the hero says so). */
function HeartRateSections({ vm }: { vm: HeartRateVM }) {
  const { t } = useTranslation("health");
  // A minute without a reading is a gap, never a line across it. Shaped once per load, not per render.
  const series = useMemo(
    () => ({
      value: {
        points: vm.points.map((p) => ({ t: p.t, bpm: p.v })),
        zones: vm.zoneBands.map((z) => ({ zone: z.zone, label: z.label, min: z.min, max: z.max ?? vm.maxHr })),
        now: vm.isToday && vm.latest ? vm.latest.t : undefined,
      },
      reason: null,
      provisional: false,
    }),
    [vm],
  );
  if (!vm.points.some((p) => p.v !== null) && !vm.latest) return null;
  return (
    <View className="gap-3">
      <SectionShell variant="card" title={t("title.throughDay")} info={{ title: t("heartRate.chartInfoTitle"), body: t("heartRate.chartInfoBody") }}>
        <IntradayHrChart data={series} zoned />
      </SectionShell>
      <SectionShell variant="card" title={t("title.timeInZones")} info={cardInfo("Time in zones")}>
        <ZoneBars variant="rows" data={zoneBars(vm.zones)} note={vm.zoneNote} emptyCopy={vm.isToday ? t("heartRate.zonesEmptyToday") : t("heartRate.zonesEmptyDay")} />
      </SectionShell>
    </View>
  );
}

function IllnessAlert() {
  const { c } = useTheme();
  const { t } = useTranslation("health");
  return (
    <Card ring={c["alert-ring"]} className="flex-row gap-3 px-4 py-3">
      {/* min-w-0 flex-1: the card's width, so the sentence wraps in it (an auto-width row would size it to its content). */}
      <View accessibilityRole="alert" className="min-w-0 flex-1 flex-row gap-3">
        <View className="mt-px">
          <Icon icon={CircleAlert} size={20} tone="recovery-red-text" strokeWidth={1.75} />
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-base font-semibold leading-[22px]">{t("monitor.illnessTitle")}</Text>
          <Text className="text-[15px] leading-[22px] text-foreground-secondary">{t("monitor.illnessBody")}</Text>
        </View>
      </View>
    </Card>
  );
}

export function MonitorScreen() {
  const { t } = useTranslation("health");
  const { data, error, reload } = useDayScreen("monitor", getMonitor);
  const hr = useDayScreen("heartRate", getHeartRate);
  const now = useLiveDay(hr.data?.vm.isToday ?? false, hr.reload);
  if (error || hr.error) {
    const retry = () => {
      if (error) reload();
      if (hr.error) hr.reload();
    };
    return <ErrorView detail title={t("title.healthMonitor")} retry={retry} />;
  }
  if (!data || !hr.data) return <MonitorLoading />;
  const { vm, d, today } = data;
  // No blood pressure reading on the day, before it or in the 30 days to it: neither the BP tile nor its section (owner, 2026-11-29).
  const bp = vm.bloodPressure;
  // The history holds a point for every day of its window, readings or not: only a real reading shows the section, so
  // with no blood pressure (none synced, or its permission off) there is no empty card.
  const hasBp = !!bp.latest.value || !!bp.latestPrior || bp.history.some((p) => p.systolic !== null && p.diastolic !== null);
  // Only what has a value: a tile or a row with nothing in it is left out (the hero says why when the night is missing).
  const tiles = vm.vitals.filter((v) => v.metric.value !== null || !!v.customValue);
  const rows = vm.measurements.filter((m) => m.metric.value !== null);
  const bpTitle = t("title.bloodPressure");
  return (
    <DetailShell
      title={t("title.healthMonitor")}
      dateSwitcher={{ mode: "day" }}
      info={MONITOR_INFO}
      hero={<HeartRateHero vm={hr.data.vm} now={now} />}
      summary={vm.illness && <IllnessAlert />}
      bodySkeleton={readingsSkeleton()}
      primary={
        <View className="gap-8">
          <SectionShell variant="section" title={t("title.lastNight")}>
            <View className="gap-3">
              <Count count={vm.count} />
              {tiles.length > 0 && <VitalTiles vitals={tiles} day={d} today={today} />}
            </View>
          </SectionShell>
          <HeartRateSections vm={hr.data.vm} />
          {hasBp && (
            <SectionShell
              variant="section"
              title={bpTitle}
              aside={<InfoButton info={bpInfo(bp.guideline)} label={bpTitle} variant="card" />}
              action={{ label: t("bloodPressure.detail"), href: vitalHref("bp", d, today) }}
            >
              <View className="gap-3">
                <BloodPressureCard summary={bp} day={d} />
                <TextLink href="/health/blood-pressure">{i18n.t("bloodPressure:link")}</TextLink>
              </View>
            </SectionShell>
          )}
          {d === today && <CycleNote />}
        </View>
      }
      footer={
        <View className="gap-8">
          {/* ECG and irregular rhythm notifications come only from the Google Health API (Settings › Data source ›
              Google Health; Health Connect has neither), so the section shows once readings have been fetched. */}
          {(vm.heartRhythm.ecg.length > 0 || vm.heartRhythm.irn.count > 0) && (
            <SectionShell variant="section" title={t("title.heartRhythm")}>
              <HeartRhythm rhythm={vm.heartRhythm} />
            </SectionShell>
          )}
          {rows.length > 0 && (
            <SectionShell variant="section" title={t("title.measurements")}>
              <Measurements rows={rows} at={(href) => dayHref(href, d, today)} />
            </SectionShell>
          )}
        </View>
      }
    />
  );
}

const readingsSkeleton = () => (
  <SectionShell variant="section" title={i18n.t("health:title.lastNight")}>
    <VitalTilesSkeleton />
  </SectionShell>
);

/**
 * Health Monitor loading (spec §7.8, §5.19): the date row, the heart rate hero, the vital tiles, the day's heart rate,
 * then the two measurements every user has (Heart rhythm shows only with readings, so it is not drawn ahead).
 */
function MonitorLoading() {
  const { t } = useTranslation("health");
  return (
    <DetailShell
      loading
      title={t("title.healthMonitor")}
      dateSwitcher={{ mode: "day" }}
      hero={<HeartRateHeroSkeleton />}
      primary={
        <View className="gap-8">
          {readingsSkeleton()}
          <SectionShell variant="card" title={t("title.throughDay")}>
            <IntradayHrChartSkeleton />
          </SectionShell>
        </View>
      }
      bodySkeleton={readingsSkeleton()}
      footer={
        <View className="gap-8">
          <SectionShell variant="section" title={t("title.measurements")}>
            <Card className="gap-0 px-4 py-1">
              <Divided>
                <KeyStatRowSkeleton variant="row" label={metricLabel("weight")} icon={STAT_ICON.weight ? <Icon icon={STAT_ICON.weight} size={20} tone="muted-foreground" /> : undefined} />
                <KeyStatRowSkeleton variant="row" label={metricLabel("body_fat")} icon={STAT_ICON.body_fat ? <Icon icon={STAT_ICON.body_fat} size={20} tone="muted-foreground" /> : undefined} />
              </Divided>
            </Card>
          </SectionShell>
        </View>
      }
    />
  );
}
