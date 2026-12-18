// Health Monitor's hero: heart rate, laid out as WHOOP's Health Monitor (owner, 2026-12-06). A label, the heart, the
// bpm, "BPM", the zone and five zone segments on the left; the recent line on the right, ending at now under a dashed
// marker, all over WHOOP's fading grid. Three states:
// - today with the band live over Bluetooth (from halo src/screens/health/HeartRate.tsx `LiveHero`): its bpm, beating,
//   the last 2 minutes, the live RMSSD, the Live pill and Stop;
// - today otherwise: Health Connect's newest reading, how long ago, the 30 minutes ending there, and Go live (which
//   opens Settings › Live heart rate to find the band);
// - a past day: the day's average and its line, without a zone (an average has none).
// Live readings are display-only; the chart and zones below stay Health Connect's.
import { useMemo, type ReactNode } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n/config";
import { ZONE_COLOR } from "@/lib/bands";
import { MISSING } from "@/lib/format";
import type { HeartRateVM, ZoneRow } from "@/queries/types";
import { useLiveBle, useLiveBleControl } from "@/state/liveBle";
import { cn } from "@/ui/cn";
import { BeatingHeart, GoLiveButton, LivePill, LiveTrace, StopLiveButton } from "@/ui/metrics/LiveHeartRate";
import { CAPTION, LABEL } from "@/ui/metrics/primitives";
import { GridBackdrop, Sparkline } from "@/ui/metrics/Sparkline";
import { push } from "@/ui/navigate";
import type { TokenName } from "@/ui/palette";
import { SkeletonText } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";
import { LastReading } from "./LastReading";

/** Settings › Live heart rate, scanning on arrival (the go-live flow). */
export const GO_LIVE_HREF = "/settings?s=live&go=1";

const RECENT_MS = 30 * 60_000;
const TRACE_H = 120;
/** A unit, the same in every language (docs/i18n.md glossary). */
const UNIT = "bpm";

/** The zone `bpm` sits in on the day's bounds: 0 below Zone 1, null without bounds (no scored day yet). */
export function zoneOf(bands: ZoneRow[], bpm: number | null): number | null {
  if (bpm === null || !bands.length) return null;
  let z = 0;
  for (const b of bands) if (bpm >= b.min) z = Math.max(z, b.zone);
  return z;
}

/** Five segments; those up to the zone take each zone's colour. */
function ZoneSegments({ zone }: { zone: number }) {
  const { c } = useTheme();
  return (
    <View accessibilityElementsHidden className="flex-row gap-1">
      {[1, 2, 3, 4, 5].map((z) => (
        <View key={z} className="h-1 w-6 rounded-full" style={{ backgroundColor: z <= zone ? c[ZONE_COLOR[z] as TokenName] : c.border }} />
      ))}
    </View>
  );
}

/** The left column and the line beside it, then what is under them (pill, captions, buttons). */
function Layout({ bpm, zone, aria, live, lost, trace, children }: { bpm: number | null; zone: number | null; aria: string; live: boolean; lost?: boolean; trace: ReactNode; children?: ReactNode }) {
  const { t } = useTranslation("health");
  return (
    <View className="w-full max-w-[400px] gap-3 py-4">
      <View className="relative flex-row items-end gap-4 py-2">
        <GridBackdrop cell={20} />
        <View className="shrink-0 gap-2">
          <Text className={cn(LABEL, "text-foreground")}>{t("title.heartRate")}</Text>
          <View accessible accessibilityLabel={aria} className="gap-1">
            <View accessibilityElementsHidden>
              <BeatingHeart bpm={bpm ?? 60} live={live && !lost} size={28} />
            </View>
            <Text accessibilityElementsHidden className="font-numeric text-[64px] font-bold leading-[68px] tracking-[-0.02em] tabular-nums">
              {bpm === null ? MISSING : String(bpm)}
            </Text>
            <Text accessibilityElementsHidden className={cn(LABEL, "text-foreground-secondary")}>
              {UNIT}
            </Text>
          </View>
          {zone !== null && (
            <View className="gap-2">
              <Text className="text-base font-medium leading-6 text-foreground-secondary">{t("heartRate.zone", { zone })}</Text>
              <ZoneSegments zone={zone} />
            </View>
          )}
        </View>
        <View className="min-w-0 flex-1" style={{ height: TRACE_H }}>
          {trace}
        </View>
      </View>
      {children}
    </View>
  );
}

/** "HRV 42 ms · RMSSD, last minute", "HRV: measuring…" while too few clean beats, or null without RR. */
function rmssdLine(rmssd: number | null, rrCount: number): string | null {
  if (rmssd !== null) return i18n.t("health:live.rmssd", { rmssd: Math.round(rmssd) });
  return rrCount ? i18n.t("health:live.measuring") : null;
}

/** The band live. It reads the per-beat data itself, so only it re-renders with each flush (≤ 4 a second). */
function LiveHero({ bands }: { bands: ZoneRow[] }) {
  const { t } = useTranslation("health");
  const live = useLiveBle();
  const lost = live.status !== "live";
  const hrv = rmssdLine(live.rmssd, live.rrMs.length);
  const aria = t(`live.${lost ? "ariaLost" : "ariaLive"}${live.device?.name ? "From" : ""}`, { bpm: live.bpm ?? t("live.unknown"), device: live.device?.name });
  return (
    <Layout bpm={live.bpm} zone={zoneOf(bands, live.bpm)} aria={aria} live lost={lost} trace={<LiveTrace history={live.history} height={TRACE_H} caption={false} />}>
      <View className="flex-row flex-wrap items-center gap-3">
        <LivePill name={live.device?.name ?? null} lost={lost} />
        {!!hrv && <Text className={CAPTION}>{hrv}</Text>}
      </View>
      {live.contact === false && <Text className="text-[13px] font-medium leading-[18px] text-recovery-red-text">{t("live.noContact")}</Text>}
      <StopLiveButton size="sm" onPress={() => void live.disconnect()} className="self-start" />
    </Layout>
  );
}

/** Health Connect's minutes: today's 30 ending at the newest reading, a past day's whole day, in WHOOP's blue. */
function ReadingHero({ vm, now }: { vm: HeartRateVM; now: number }) {
  const { t } = useTranslation("health");
  const { c } = useTheme();
  const { status } = useLiveBleControl();
  const { values, avg } = useMemo(() => {
    const from = vm.isToday && vm.latest ? vm.latest.t - RECENT_MS : -Infinity;
    const vs = vm.points.filter((p) => p.t >= from).map((p) => p.v);
    const all = vm.points.flatMap((p) => (p.v === null ? [] : [p.v]));
    return { values: vs, avg: all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : null };
  }, [vm]);
  const bpm = vm.isToday ? (vm.latest?.bpm ?? null) : avg;
  return (
    <Layout
      bpm={bpm}
      zone={vm.isToday ? zoneOf(vm.zoneBands, bpm) : null}
      aria={bpm === null ? t(vm.isToday ? "heartRate.noneToday" : "heartRate.noneDay") : t("heartRate.statAriaBpm", { label: t(vm.isToday ? "title.heartRate" : "heartRate.dayAverage"), spoken: bpm })}
      live={false}
      trace={<Sparkline values={values} color={c.strain} className="flex-1" now />}
    >
      {vm.isToday ? (
        vm.latest ? <LastReading t={vm.latest.t} now={now} /> : <Text className={CAPTION}>{t("heartRate.noneToday")}</Text>
      ) : (
        <Text className={CAPTION}>{avg === null ? t("heartRate.noneDay") : t("heartRate.dayAverage")}</Text>
      )}
      {vm.isToday && <GoLiveButton size="sm" status={status} onPress={() => push(GO_LIVE_HREF)} className="self-start" />}
    </Layout>
  );
}

/** Today and live (or reconnecting): the band's section. Otherwise Health Connect's reading for the day. */
export function HeartRateHero({ vm, now }: { vm: HeartRateVM; now: number }) {
  const { status } = useLiveBleControl();
  if (vm.isToday && (status === "live" || status === "lost")) return <LiveHero bands={vm.zoneBands} />;
  return <ReadingHero vm={vm} now={now} />;
}

export function HeartRateHeroSkeleton() {
  const { t } = useTranslation("health");
  return (
    <View accessibilityElementsHidden className="w-full max-w-[400px] gap-2 py-4">
      <Text className={cn(LABEL, "text-foreground")}>{t("title.heartRate")}</Text>
      <SkeletonText lh={68} fs={64} className="w-[100px]" />
      <SkeletonText className="w-28" />
    </View>
  );
}
