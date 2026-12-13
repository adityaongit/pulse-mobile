// The Google Health app's monthly trends `/trend-log` (`?kind=ir|bp`): pick a month that has ended, the result the app
// showed, and optionally its own words. One entry per kind and month; saving a month again replaces it. Pulse-only.
import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react-native";
import { deleteTrend, saveTrend } from "@/actions/labs";
import { formatDay } from "@/lib/format";
import { getTrends, monthStep } from "@/queries/metabolic";
import { TREND_LEVELS, trendLevelLabel, type TrendKind, type TrendLevel } from "@/queries/log";
import { Chips, Field, FormAlert, Input } from "@/screens/log/fields";
import { useScreen } from "@/screens/useScreen";
import { actionCtx, dataChanged } from "@/state/app";
import { Button } from "@/ui/Button";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { CAPTION, StatusChip } from "@/ui/metrics/primitives";
import { Press } from "@/ui/Press";
import { Segmented } from "@/ui/Segmented";
import { TaskPage, TaskSection } from "@/ui/shells/TaskPage";
import { Text } from "@/ui/Text";
import { toast } from "@/ui/Toast";
import { LEVEL_TONE, Row } from "./parts";

const MONTH_LABEL: Intl.DateTimeFormatOptions = { month: "short", year: "numeric" };

export function TrendLogScreen() {
  const { t } = useTranslation("labs");
  const { kind: raw } = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<TrendKind>(raw === "bp" ? "bp" : "ir");
  const { data } = useScreen(getTrends, ["trendLog"]);
  const [month, setMonth] = useState("");
  const [level, setLevel] = useState<TrendLevel | "">("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (!data) return <TaskPage title={t("trend.title")}><View className="h-40" /></TaskPage>;

  // Months that have ended, newest first: a month's trend comes out after it.
  const current = data.today.slice(0, 7);
  const months = Array.from({ length: 12 }, (_, i) => monthStep(current, -(i + 1)));
  const saved = data.trends[kind];
  const save = async () => {
    if (!month || !level) return setError(t("error.invalid"));
    setSaving(true);
    const r = await saveTrend(actionCtx(), kind, { month, level, ...(text.trim() ? { text: text.trim() } : {}) }).catch(() => ({ ok: false as const, error: t("form.saveFailed") }));
    setSaving(false);
    if (!r.ok) {
      haptic.error();
      return setError(r.error);
    }
    dataChanged();
    toast.success(t("trend.saved"));
    setMonth("");
    setLevel("");
    setText("");
  };
  const remove = async (m: string) => {
    haptic.tap();
    await deleteTrend(actionCtx(), kind, m);
    dataChanged();
  };

  return (
    <TaskPage
      title={t("trend.title")}
      footer={
        <>
          {!!error && <FormAlert>{error}</FormAlert>}
          <Button onPress={() => void save()} disabled={saving}>
            {t("actions.save", { ns: "common" })}
          </Button>
        </>
      }
    >
      <View className="gap-6 pt-2">
        <Text className={CAPTION}>{t("trend.intro")}</Text>
        <Segmented
          label={t("trend.kind")}
          fill
          value={kind}
          options={[
            { value: "ir", label: t("trend.ir") },
            { value: "bp", label: t("trend.bp") },
          ]}
          onChange={(k) => (setKind(k), setError(null))}
          textClassName="text-[13px] font-bold uppercase tracking-[0.1em]"
        />
        <View className="gap-3">
          <TaskSection>{t("trend.month")}</TaskSection>
          <Chips label={t("trend.month")} options={months.map((m) => [m, formatDay(m, MONTH_LABEL)] as const)} value={month} onChange={(v) => (setMonth(v as string), setError(null))} />
        </View>
        <View className="gap-3">
          <TaskSection>{t("trend.level")}</TaskSection>
          <Chips label={t("trend.level")} options={TREND_LEVELS.map((l) => [l, trendLevelLabel(l)] as const)} value={level} onChange={(v) => (setLevel(v as TrendLevel | ""), setError(null))} />
          <Field label={t("trend.text")} hint={t("trend.textHint")}>
            <Input accessibilityLabel={t("trend.text")} value={text} onChangeText={setText} maxLength={160} />
          </Field>
        </View>
        <View className="gap-3">
          <TaskSection>{t("trend.history")}</TaskSection>
          {!saved.length && <Text className={CAPTION}>{t("trend.none")}</Text>}
          {saved.map((r) => (
            <Row
              key={r.id}
              label={formatDay(r.month, { month: "long", year: "numeric" })}
              description={r.text}
              aside={
                <View className="shrink-0 flex-row items-center gap-1">
                  <StatusChip tone={LEVEL_TONE[r.level]}>{trendLevelLabel(r.level)}</StatusChip>
                  <Press accessibilityRole="button" accessibilityLabel={t("trend.remove", { month: formatDay(r.month, MONTH_LABEL) })} onPress={() => void remove(r.month)} className="h-11 w-11 items-center justify-center rounded-full">
                    <Icon icon={X} size={18} tone="muted-foreground" />
                  </Press>
                </View>
              }
            />
          ))}
        </View>
        <Text className={CAPTION}>{t("trend.disclaimer")}</Text>
      </View>
    </TaskPage>
  );
}
