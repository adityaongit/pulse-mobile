// Activity Cost (what each kind of workout costs next-morning Recovery, and how long it takes to come back) and detected
// activities (sustained raised heart rate with no workout recorded), from halo src/screens/detail/ActivityCost.tsx (its
// fields and copy) drawn with Pulse's kit. The wording lives in src/queries/activityCost.ts.
import { saveDetected } from "@/actions/detected";
import { toast } from "@/ui/Toast";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Activity } from "lucide-react-native";
import type { DeltaDir, Tone } from "@/lib/bands";
import { i18n } from "@/i18n/config";
import { clock, formatValue } from "@/lib/format";
import { baselineText, bounceText, costCaption, costSentence, costTone, costValue } from "@/queries/activityCost";
import type { ActivityCostEntry, ActivityCostVM, ActivityVM, DetectedItem } from "@/queries/types";
import { Card, SECONDARY_ROW } from "@/ui/Card";
import { cn } from "@/ui/cn";
import { Divided } from "@/ui/Divided";
import { Icon } from "@/ui/Icon";
import { ACTIVITY_ICON } from "@/ui/icons";
import { CAPTION, DeltaMark, LABEL } from "@/ui/metrics/primitives";
import { InfoCardTrigger, type InfoContent } from "@/ui/shells/InfoButton";
import { Text } from "@/ui/Text";
import { HERO, StatRow } from "@/screens/strain/TrainingCards";

/** The change's direction as KeyStatRow marks it: a dip is down and bad, a lift up and good, barely any a dot. */
const MARK: Record<ReturnType<typeof costTone>, { dir: DeltaDir; tone: Tone }> = { cost: { dir: "down", tone: "bad" }, lift: { dir: "up", tone: "good" }, flat: { dir: "flat", tone: "neutral" } };

/** The change in the foreground colour with its direction mark beside it. */
function CostValue({ e, value, className }: { e: ActivityCostEntry; value: string; className: string }) {
  const mark = MARK[costTone(e)];
  return (
    <View className="shrink-0 flex-row items-center gap-2">
      <Text className={cn(className, "tabular-nums")}>{value}</Text>
      <DeltaMark dir={mark.dir} tone={mark.tone} />
    </View>
  );
}

function CostRow({ e, minSessions }: { e: ActivityCostEntry; minSessions: number }) {
  const { t } = useTranslation("strain");
  const value = costValue(e);
  if (value === null) return null;
  const caption = costCaption(e, minSessions);
  return (
    <View accessible accessibilityLabel={t("cost.spoken", { name: e.name, value, caption })} className="min-h-14 flex-row items-center gap-3 py-2">
      <Icon icon={ACTIVITY_ICON[e.kind]} size={20} tone="muted-foreground" strokeWidth={1.75} />
      <View className="min-w-0 flex-1">
        <Text className={LABEL}>{e.name}</Text>
        <Text className={cn(CAPTION, "mt-0.5")}>{caption}</Text>
      </View>
      <CostValue e={e} value={value} className="font-numeric text-xl font-bold leading-6" />
    </View>
  );
}

/** A kind with enough workouts to measure; one without is left out rather than drawn as "--". */
export const measured = (e: ActivityCostEntry) => costValue(e) !== null;

/** What the costs are measured against and the caveat, for the Recovery cost (i). */
export function costInfo(title: string, vm: Pick<ActivityCostVM, "baseline" | "baselineKind">, sentence?: string): InfoContent {
  const base = baselineText(vm);
  const lines = [sentence, base && `${base}.`, i18n.t("strain:cost.caveat")].filter((l): l is string => !!l);
  return { title, body: lines.join("\n\n") };
}

/** Activities' "Recovery cost": a row per measured kind (`items`, all by default). */
export function ActivityCostList({ vm, items = vm.items }: { vm: ActivityCostVM; items?: ActivityCostEntry[] }) {
  return (
    <Card className="gap-0 px-4 py-1">
      <Divided>
        {items.filter(measured).map((e) => (
          <CostRow key={e.kind} e={e} minSessions={vm.minSessions} />
        ))}
      </Divided>
    </Card>
  );
}

/** The Activity screen's card: this kind's cost, the morning after this workout, and the baseline. Shown only once the kind is measured. */
export function ActivityCostCard({ cost }: { cost: NonNullable<ActivityVM["cost"]> }) {
  const { t } = useTranslation("strain");
  const e = cost.item;
  const value = costValue(e);
  if (value === null) return null;
  // [label, value, a word rather than a number]
  const rows: [string, string, boolean][] = [];
  if (cost.nextMorning !== null) rows.push([t("cost.afterThis"), `${formatValue("int", cost.nextMorning)}%`, false]);
  // Only a dip has a bounce-back.
  if (costTone(e) === "cost") rows.push([t("cost.bounceBack"), bounceText(e), true]);
  if (cost.baseline !== null) rows.push([cost.baselineKind === "rest" ? t("cost.restDay") : t("cost.average"), `${formatValue("int", cost.baseline)}%`, false]);
  return (
    <Card className="gap-3 px-4 py-4">
      <View accessible accessibilityLabel={t("cost.spokenValue", { value })} className="gap-1">
        <View className="flex-row items-center">
          <CostValue e={e} value={value} className={HERO} />
        </View>
        <Text className={LABEL}>{t("cost.nextMorning")}</Text>
      </View>
      <Divided>
        {rows.map(([k, v, word]) => (
          <StatRow key={k} label={k} value={v} word={word} spoken={`${k}: ${v}`} />
        ))}
      </Divided>
    </Card>
  );
}

/** The Activity screen's Recovery cost (i): this kind's sentence, then the baseline and caveat. */
export const activityCostInfo = (title: string, cost: NonNullable<ActivityVM["cost"]>) => costInfo(title, cost, costSentence(cost.item, cost));

/**
 * A detected activity among the day's rows: the timeline row's shape (spec §5.12) with a dashed, unfilled chip and a
 * muted name, and no detail screen to open: a tap explains what it is. Shown for reference only.
 */
/** Saves a detected window as a workout in Health Connect (#98) and says how it went. */
async function save(item: DetectedItem) {
  const r = await saveDetected(item);
  if (r === "saved") toast.success(i18n.t("strain:detected.saved"));
  else toast.error(i18n.t(r === "denied" ? "strain:detected.denied" : "strain:detected.failed"));
}

export function DetectedRow({ item, timeZone }: { item: DetectedItem; timeZone?: string }) {
  const { t } = useTranslation("strain");
  const s = clock(item.start, timeZone);
  const e = clock(item.end, timeZone);
  return (
    <InfoCardTrigger
      info={{ title: t("detected.title"), body: t("detected.note"), action: { label: t("detected.save"), onPress: () => void save(item) } }}
      accessibilityLabel={t("detected.spoken", { label: item.label.toLowerCase(), hr: item.avgHr, start: s, end: e })}
      className={cn(SECONDARY_ROW, "h-14 flex-row items-center gap-3 pl-1.5 pr-3")}
    >
      <View className="h-11 w-[84px] shrink-0 flex-row items-center justify-center gap-1.5 rounded-md border-[1.5px] border-dashed border-strain">
        <Icon icon={item.kind === "cardio" ? Activity : ACTIVITY_ICON[item.kind]} size={16} tone="strain-text" strokeWidth={1.75} />
        <Text className="font-numeric text-xl font-bold tabular-nums text-strain-text">{formatValue("pct", item.strain)}</Text>
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-[15px] font-bold uppercase leading-5 tracking-[0.1em] text-foreground-secondary">{t("detected.title")}</Text>
        <Text className="text-xs font-medium leading-4 text-muted-foreground" numberOfLines={1}>{item.steps ? t("detected.lineSteps", { label: item.label, hr: item.avgHr, steps: formatValue("grouped", item.steps) }) : t("detected.line", { label: item.label, hr: item.avgHr })}</Text>
      </View>
      <View className="shrink-0 items-end">
        <Text className="font-numeric text-xs font-medium leading-4 tabular-nums text-foreground-secondary">{s}</Text>
        <Text className="font-numeric text-xs font-medium leading-4 tabular-nums text-foreground-secondary">{e}</Text>
      </View>
    </InfoCardTrigger>
  );
}
