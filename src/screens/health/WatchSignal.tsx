// A watch signal's card, shared by Blood pressure and Metabolic health (docs/algorithms/watch-signals.md): the month
// against the person's own three before it, what moved it, the days the next one has and needs, the year's line and the
// study's thirds. Never a reading: the card says so, and its (i) says where the formula comes from and how little it can
// tell.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import type { SignalKind, SignalLevel } from "@/core/algorithms/watchSignals";
import { i18n } from "@/i18n/config";
import type { ChipTone } from "@/lib/bands";
import { DAY, formatDay, formatValue, spoken, type FormatKey } from "@/lib/format";
import { quantity } from "@/lib/units";
import type { SignalInput, SignalSummary, WatchSignalVM } from "@/queries/watchSignals";
import { P } from "@/screens/_lib/info";
import { Bar } from "@/screens/goals/parts";
import { BODY, Group, NOTE, valueText } from "@/screens/labs/parts";
import { Card } from "@/ui/Card";
import { CAPTION, DeltaMark, LABEL, StatusChip, ValueUnit } from "@/ui/metrics/primitives";
import { Sparkline } from "@/ui/metrics/Sparkline";
import { InfoButton, type InfoContent } from "@/ui/shells/InfoButton";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";

const TONE: Record<SignalLevel, ChipTone> = { higher: "warning", same: "neutral", lower: "optimal" };
const THIRD = ["low", "mid", "high"] as const;
const SHOWN: Record<SignalInput["key"], { unit?: string; format: FormatKey }> = {
  rhr: { unit: "bpm", format: "int" },
  hrv: { unit: "ms", format: "int" },
  steps: { format: "grouped" },
  bedH: { unit: "h", format: "decimal1" },
  bedSdH: { unit: "h", format: "decimal1" },
  weight: { unit: "kg", format: "decimal1" },
};
const monthName = (month: string) => formatDay(month, { month: "long" });

const signalInfo = (kind: SignalKind): InfoContent => ({
  title: i18n.t(`watchSignals:title.${kind}`),
  body: (
    <>
      {([`info.${kind}From`, `info.${kind}Skill`, "next.rule", "info.limits", `info.${kind}Other`] as const).map((k) => (
        <P key={k}>{i18n.t(`watchSignals:${k}`)}</P>
      ))}
    </>
  ),
});

/** When a signal without a level can have its first. */
const firstText = (s: SignalSummary) => i18n.t("watchSignals:next.first", { date: formatDay(s.next.day, DAY.monthDay) });

/** The full days the next level has and the days still to go, as a bar with both under it; titled with its month once there is a level. */
function NextLevel({ signal: { level, soFar, next } }: { signal: SignalSummary }) {
  const { t } = useTranslation("watchSignals");
  const { c } = useTheme();
  const title = level && (soFar ? monthName(next.month) : t("next.month", { month: monthName(next.month) }));
  const have = t("next.have", { count: next.have });
  const toGo = next.toGo ? t("next.toGo", { count: next.toGo }) : t("next.done");
  return (
    <View accessible accessibilityLabel={[title, have, toGo].filter(Boolean).join(", ")} className="gap-1.5">
      {!!title && <Text className={CAPTION}>{title}</Text>}
      <Bar value={next.have / (next.have + next.toGo)} color={c["foreground-secondary"]} />
      <View className="flex-row justify-between gap-3">
        <Text className={NOTE}>{have}</Text>
        <Text className={NOTE}>{toGo}</Text>
      </View>
    </View>
  );
}

/** A signal on a Health tab card: its name (not when it is the card's title), the level with its month or when it can have one, its source, and the next one's days. */
export function SignalLine({ kind, signal: s, titled }: { kind: SignalKind; signal: SignalSummary; titled?: boolean }) {
  const { t } = useTranslation("watchSignals");
  return (
    <View className="gap-2">
      {!titled && <Text className={LABEL}>{t(`title.${kind}`)}</Text>}
      {s.level ? (
        <StatusChip tone={TONE[s.level]}>{t(s.soFar ? "chip.soFar" : "chip.done", { month: monthName(s.month), level: t(`level.${s.level}`) })}</StatusChip>
      ) : (
        <Text className={BODY}>{firstText(s)}</Text>
      )}
      <Text className={NOTE}>{t(`source.${kind}`)}</Text>
      <NextLevel signal={s} />
    </View>
  );
}

/**
 * One input: the month's value and its change from the months before, coloured by the way it pushed the signal. `plain`:
 * only what went in, so no colour, and a change too small to show keeps its row (it didn't move anything).
 */
function Input({ input, plain }: { input: Omit<SignalInput, "up"> & { up?: boolean }; plain?: boolean }) {
  const { t } = useTranslation("watchSignals");
  const { unit, format } = SHOWN[input.key];
  const q = quantity(unit);
  const diff = input.now - input.before;
  const value = formatValue(format, q.value(input.now));
  const size = formatValue(format, q.change(Math.abs(diff)));
  const flat = size === formatValue(format, 0);
  if (flat && !plain) return null;
  const change = flat ? size : `${diff > 0 ? "+" : "−"}${size}`;
  const label = t(`input.${input.key}`);
  return (
    <View accessible accessibilityLabel={t(flat ? "inputs.spokenSame" : "inputs.spoken", { label, value: spoken(value, q.unit), change: spoken(change, q.unit) })} className="min-h-8 flex-row items-center gap-3">
      <Text className="min-w-0 flex-1 text-[15px] leading-[22px]">{label}</Text>
      <ValueUnit value={value} unit={q.unit} className="font-numeric text-lg font-bold leading-6" />
      <View className="min-w-16 flex-row items-center justify-end gap-1.5">
        <DeltaMark dir={flat ? "flat" : diff > 0 ? "up" : "down"} tone={plain ? "neutral" : input.up ? "bad" : "good"} />
        <Text className="text-[13px] font-semibold leading-4 tabular-nums text-foreground-secondary">{change}</Text>
      </View>
    </View>
  );
}

export function WatchSignal({ signal: s }: { signal: WatchSignalVM }) {
  const { t } = useTranslation("watchSignals");
  const title = t(`title.${s.kind}`);
  const kg = quantity("kg");
  return (
    <Group title={title}>
      <Card className="gap-4 p-4">
        <View className="flex-row items-start justify-between gap-3">
          <View className="min-w-0 flex-1 gap-2">
            {s.level && <StatusChip tone={TONE[s.level]}>{t(`level.${s.level}`)}</StatusChip>}
            <Text className={BODY}>
              {s.level ? t(s.soFar ? "month.soFar" : "month.done", { month: monthName(s.month), from: monthName(s.from), to: monthName(s.to) }) : firstText(s)}
            </Text>
          </View>
          <InfoButton info={signalInfo(s.kind)} label={title} variant="card" />
        </View>

        {s.level && (
          <View className="gap-1">
            <Text className={CAPTION}>{t(s.level === "same" ? "inputs.same" : "inputs.moved")}</Text>
            {s.inputs.map((i) => (
              <Input key={i.key} input={i} plain={s.level === "same"} />
            ))}
          </View>
        )}

        {s.level && s.weight && (
          <View className="gap-1">
            <Input input={{ key: "weight", ...s.weight }} plain />
            <Text className={NOTE}>{t("weight.note", { amount: `${valueText(kg.change(1), 1)} ${kg.unit}` })}</Text>
          </View>
        )}

        <NextLevel signal={s} />
        {!s.level && <Text className={NOTE}>{t("next.rule")}</Text>}

        {s.history.filter((v) => v !== null).length > 1 && (
          <View className="gap-1">
            <Text className={CAPTION}>{t("year.title")}</Text>
            <Sparkline className="h-12" values={s.history} now />
            <Text className={NOTE}>{t(`year.${s.kind}`)}</Text>
          </View>
        )}

        {s.study && (
          <View className="gap-1">
            <Text className={CAPTION}>{t("study.title")}</Text>
            <Text className={BODY}>{t(`study.${s.kind}`, { third: t(`third.${THIRD[s.study.third]}`), n: s.study.per100 })}</Text>
            <Text className={NOTE}>{t(`basis.${s.study.model}`, { date: s.study.panelDay ? formatDay(s.study.panelDay, DAY.full) : "" })}</Text>
          </View>
        )}

        <Text className={BODY}>{t(`note.${s.kind}`)}</Text>
      </Card>
    </Group>
  );
}
