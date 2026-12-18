// Report a problem (docs/telemetry.md § Shake to report): opened by a shake or from Settings › App › Privacy. The
// person writes what went wrong (with error reports off, the page says so first and offers to turn them on); Send passes their words and the screen's route to Sentry as feedback (sendFeedback).
// No screenshot: the screens show health data.
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { sendFeedback, setTelemetryEnabled, telemetryEnabled } from "@/lib/telemetry";
import { Button } from "@/ui/Button";
import { goBack } from "@/ui/navigate";
import { TaskPage } from "@/ui/shells/TaskPage";
import { Text } from "@/ui/Text";
import { toast } from "@/ui/Toast";
import { TextField } from "@/screens/settings/controls";

const MAX = 2000;

export function ReportPage() {
  const { t } = useTranslation("settings");
  const { from } = useLocalSearchParams<{ from?: string }>();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  // Reports go the way error reports do: with those off, say so before anything is typed, and offer to turn them on.
  const [enabled, setEnabled] = useState(true);
  useEffect(() => void telemetryEnabled().then(setEnabled), []);
  const send = async () => {
    setSending(true);
    const ok = await sendFeedback(text, from || "settings");
    setSending(false);
    if (ok) setSent(true);
    else toast.error(t((await telemetryEnabled()) ? "report.failed" : "report.off"));
  };
  return (
    <TaskPage
      title={t("report.title")}
      done={sent ? { title: t("report.sentTitle"), body: t("report.sentBody"), onDone: goBack } : null}
      footer={
        <Button disabled={sending || !enabled || !text.trim()} onPress={() => void send()}>
          {sending ? t("report.sending") : t("report.send")}
        </Button>
      }
    >
      <View className="gap-3">
        {!enabled && (
          <View accessibilityRole="alert" className="gap-3 rounded-xl bg-foreground/[0.04] p-4">
            <Text className="text-[15px] leading-[22px]">{t("report.off")}</Text>
            <Button
              variant="secondary"
              onPress={() => {
                setEnabled(true);
                void setTelemetryEnabled(true);
              }}
            >
              {t("report.turnOn")}
            </Button>
          </View>
        )}
        <TextField accessibilityLabel={t("report.title")} value={text} onChangeText={setText} multiline maxLength={MAX} autoFocus placeholder={t("report.placeholder")} />
        <Text className="text-[13px] leading-5 text-muted-foreground">{t("report.description")}</Text>
      </View>
    </TaskPage>
  );
}
