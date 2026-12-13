// The day's timeline `/timeline?d=` (Pulse-only; no PWA design, built from the kit): the cycle day and the journal's
// answers first, then every event of the day in time order down a rail: its time, an icon on the rail, the title and
// detail, and chips (a meal's glucose response, logged sets). A row with a page opens it.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Activity, Bed, CalendarHeart, Droplet, Dumbbell, FlaskConical, Footprints, Gauge, GlassWater, HeartPulse, Moon, Scale, Smile, Thermometer, TrendingUp, Utensils, Wind, Zap, type LucideIcon } from "lucide-react-native";
import { i18n } from "@/i18n/config";
import { clock } from "@/lib/format";
import { getTimeline, type TimelineEvent, type TimelineKind, type TimelineVM } from "@/queries/timeline";
import { useScreen } from "@/screens/useScreen";
import { Card } from "@/ui/Card";
import { Icon } from "@/ui/Icon";
import { CAPTION, StatusChip } from "@/ui/metrics/primitives";
import { push } from "@/ui/navigate";
import { Press } from "@/ui/Press";
import { useSelectedDay } from "@/ui/shells/DateSwitcher";
import { DetailShell } from "@/ui/shells/DetailShell";
import { EmptyState } from "@/ui/shells/EmptyState";
import { Text } from "@/ui/Text";
import { signedMgdl } from "../health/GlucoseScreen";

const ICON: Record<TimelineKind, LucideIcon> = {
  sleep: Moon,
  nap: Bed,
  workout: Dumbbell,
  detected: Footprints,
  food: Utensils,
  water: GlassWater,
  body: Scale,
  spo2: Wind,
  mood: Smile,
  symptom: Thermometer,
  cycle: CalendarHeart,
  labs: FlaskConical,
  trend: TrendingUp,
  bp: Gauge,
  glucose: Droplet,
  stress: Zap,
  ecg: Activity,
  irn: HeartPulse,
};

export function TimelineScreen() {
  const { t } = useTranslation("timeline");
  const [d] = useSelectedDay();
  const { data: vm } = useScreen((ctx) => getTimeline(ctx, d), ["timeline", d]);
  return <DetailShell title={t("title")} dateSwitcher={{ mode: "day" }} loading={!vm} primary={vm && <Body vm={vm} />} />;
}

function Body({ vm }: { vm: TimelineVM }) {
  const { t } = useTranslation("timeline");
  const phase = vm.cycle?.phase;
  const head = !!vm.cycle || vm.journal.length > 0;
  return (
    <View className="gap-6">
      {head && (
        <Card className="gap-2 p-4">
          {vm.cycle && (
            <Text className="text-[15px] leading-[22px]">
              {t("cycleDay", { day: vm.cycle.day })}
              {phase ? ` · ${i18n.t(`cycle:phase.${phase}`)}` : ""}
            </Text>
          )}
          {vm.journal.length > 0 && (
            <Press accessibilityRole="link" activeOpacity={0.7} onPress={() => push(vm.day === vm.today ? "/checkin" : `/checkin?d=${vm.day}`)} className="gap-0.5">
              <Text className="text-[13px] font-bold uppercase leading-4 tracking-[0.1em] text-muted-foreground">{t("journal")}</Text>
              <Text className="text-[15px] leading-[22px] text-foreground-secondary">{vm.journal.join(", ")}</Text>
            </Press>
          )}
        </Card>
      )}
      {vm.events.length ? (
        <View accessibilityRole="list">
          {vm.events.map((e, i) => (
            <EventRow key={`${e.kind}:${e.id}`} e={e} last={i === vm.events.length - 1} timeZone={vm.timeZone} />
          ))}
        </View>
      ) : (
        !head && <EmptyState body={t("empty")} />
      )}
      <Text className={CAPTION}>{t("intro")}</Text>
    </View>
  );
}

function EventRow({ e, last, timeZone }: { e: TimelineEvent; last: boolean; timeZone: string }) {
  const { t } = useTranslation("timeline");
  const { t: tg } = useTranslation("glucose");
  const time = clock(e.ts * 1000, timeZone);
  const body = (
    <View className="flex-row gap-3">
      <Text className="w-[64px] pt-1 text-right text-[13px] leading-[18px] tabular-nums text-muted-foreground">{time}</Text>
      <View className="items-center">
        <View className="h-7 w-7 items-center justify-center rounded-full bg-accent">
          <Icon icon={ICON[e.kind]} size={15} tone="foreground-secondary" strokeWidth={1.75} />
        </View>
        {!last && <View className="w-px flex-1 bg-border" />}
      </View>
      <View className="min-w-0 flex-1 gap-1 pb-5">
        <Text className="text-[15px] font-semibold leading-[22px]">{e.title}</Text>
        {!!e.detail && <Text className="text-[13px] leading-[18px] text-foreground-secondary">{e.detail}</Text>}
        {(!!e.glucose || !!e.sets) && (
          <View className="flex-row flex-wrap gap-1.5">
            {e.glucose && <StatusChip tone="neutral">{tg("meals.chip", { rise: signedMgdl(e.glucose.rise), minutes: e.glucose.minutesToPeak })}</StatusChip>}
            {!!e.sets && <StatusChip tone="neutral">{t("chip.sets", { count: e.sets })}</StatusChip>}
          </View>
        )}
      </View>
    </View>
  );
  return e.href ? (
    <Press accessibilityRole="link" activeOpacity={0.7} onPress={() => push(e.href!)}>
      {body}
    </Press>
  ) : (
    <View>{body}</View>
  );
}
