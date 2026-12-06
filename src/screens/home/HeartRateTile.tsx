// Home's heart-rate card, halo's BandTile behaviour (src/screens/home/calm.tsx) drawn with Pulse's kit. With the band
// live over Bluetooth: its bpm, beating, and the last 2 minutes. Otherwise the newest reading the live ticker
// (src/state/liveHr.tsx) holds, how long ago it was taken, and a sparkline of the 30 minutes ending there. The whole
// card opens Health Monitor, whose hero is heart rate. Only this card re-renders on a tick or a beat.
import { useMemo } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { minuteMeanHr } from "@/core/algorithms/stress";
import { RECENT_MINUTES } from "@/health/live";
import { MISSING } from "@/lib/format";
import { useLiveHr } from "@/state/liveHr";
import { showsLive, useLiveBle } from "@/state/liveBle";
import { BeatingHeart, GridBackdrop, LivePill, LiveTrace } from "@/ui/metrics/LiveHeartRate";
import { ValueUnit } from "@/ui/metrics/primitives";
import { Sparkline } from "@/ui/metrics/Sparkline";
import { SectionShell } from "@/ui/shells/SectionShell";
import { SkeletonText } from "@/ui/Skeleton";
import { useTheme } from "@/ui/theme";
import { LastReading } from "../health/LastReading";

const HREF = "/health/monitor";
const BPM = "font-numeric text-4xl font-bold leading-10 tracking-[-0.01em]";

/** Minute means of the 30 minutes ending at the newest sample's minute; a minute without a sample is a gap. */
function recentMinutes(samples: { ts: number; bpm: number }[], latestTs: number): (number | null)[] {
  const end = Math.floor(latestTs / 60) * 60 + 60;
  return minuteMeanHr(samples, end - RECENT_MINUTES * 60, end).map((v) => (v === null ? null : Math.round(v)));
}

/** With no reading at all the card is left out; `phoneOnly` (Home's no-band day) leaves it out before the first read too. */
export function HeartRateTile({ phoneOnly }: { phoneOnly?: boolean }) {
  const { c } = useTheme();
  const { t } = useTranslation("home");
  const { liveHr } = useLiveHr();
  const live = useLiveBle();
  const streaming = showsLive(live);
  const { latest, recent, updatedAt } = liveHr;
  const values = useMemo(() => (latest ? recentMinutes(recent, latest.ts) : []), [latest, recent]);
  if (!latest && phoneOnly && !streaming) return null;

  let body;
  if (streaming) {
    const lost = live.status !== "live";
    body = (
      <View className="flex-row items-center gap-4">
        <View className="shrink-0 gap-1.5">
          <View accessible accessibilityLabel={t(lost ? "heartRate.reconnecting" : "heartRate.live", { bpm: live.bpm ?? t("heartRate.unknown") })} className="flex-row items-center gap-2">
            <BeatingHeart bpm={live.bpm ?? 60} live={!lost} />
            <ValueUnit value={live.bpm === null ? MISSING : String(live.bpm)} unit="bpm" className={BPM} />
          </View>
          <LivePill name={live.device?.name ?? null} lost={lost} />
        </View>
        <View className="min-w-0 flex-1">
          <LiveTrace history={live.history} height={56} />
        </View>
      </View>
    );
  } else if (latest) {
    body = (
      <View className="flex-row items-center gap-4">
        <View className="shrink-0 gap-1">
          <View accessible accessibilityLabel={t("heartRate.latest", { bpm: latest.bpm })} className="flex-row items-center gap-2">
            <BeatingHeart bpm={latest.bpm} live={false} />
            <ValueUnit value={String(latest.bpm)} unit="bpm" className={BPM} />
          </View>
          <LastReading t={latest.ts * 1000} now={updatedAt ?? latest.ts * 1000} />
        </View>
        <View className="min-w-0 flex-1" style={{ height: 56 }}>
          <Sparkline values={values} color={c.strain} caption={t("heartRate.lastMinutes", { minutes: RECENT_MINUTES })} className="flex-1" now />
        </View>
      </View>
    );
  } else if (updatedAt === null) {
    // Before the first live read: the value's shape, nothing to say yet.
    body = (
      <View accessibilityElementsHidden className="gap-1.5">
        <SkeletonText lh={40} fs={36} className="w-24" />
        <SkeletonText className="w-28" />
      </View>
    );
  } else {
    // No reading at all: the card stays off Home rather than saying so.
    return null;
  }
  return (
    <SectionShell variant="card" title={t("heartRate.title")} info={false} href={HREF}>
      {/* WHOOP's grid behind the reading and its line (owner, 2026-12-06). */}
      <View className="relative">
        <GridBackdrop cell={18} />
        {body}
      </View>
    </SectionShell>
  );
}
