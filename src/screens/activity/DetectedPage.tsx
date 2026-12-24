// A detected activity `/detected?kind=&start=&end=&hr=` (#98, #164): what it is, its type, start and length to correct,
// Save as workout, and "Not an activity", which removes the detection for good.
import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { dismissDetected, saveDetected } from "@/actions/detected";
import { WORKOUT_TYPES, type WorkoutType } from "@/live/workout";
import { clock } from "@/lib/format";
import { DETECTED_LABEL } from "@/queries/activityCost";
import { DateTimeField } from "@/screens/log/DateTimeField";
import { Chips, Field, FormAlert, Input } from "@/screens/log/fields";
import { wallNow } from "@/screens/log/form";
import { activityName } from "@/screens/workout/activityKit";
import { actionCtx, useApp } from "@/state/app";
import { Button } from "@/ui/Button";
import { EmptyState } from "@/ui/shells/EmptyState";
import { CAPTION, LABEL } from "@/ui/metrics/primitives";
import { goBack } from "@/ui/navigate";
import { TaskPage } from "@/ui/shells/TaskPage";
import { Text } from "@/ui/Text";
import { toast } from "@/ui/Toast";
import { detectedForm, editedWindow, parseDetected, typeOfDetected, type Detected } from "./detectedForm";

export function DetectedPage() {
  const { t } = useTranslation("strain");
  const d = parseDetected(useLocalSearchParams<{ kind?: string; start?: string; end?: string; hr?: string }>());
  const timeZone = useApp((s) => s.profile?.timeZone);
  if (!d || !timeZone) return <TaskPage title={t("detected.pageTitle")}><EmptyState body={t("detected.gone")} /></TaskPage>;
  return <Form d={d} timeZone={timeZone} />;
}

function Form({ d, timeZone }: { d: Detected; timeZone: string }) {
  const { t } = useTranslation("strain");
  const [type, setType] = useState<WorkoutType>(typeOfDetected(d.kind));
  const [form, setForm] = useState(() => detectedForm(d, timeZone));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const edit = (change: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...change }));
    setError(null);
  };

  const save = async () => {
    const w = editedWindow(d, form, timeZone, Date.now());
    if (typeof w === "string") return setError(t(w === "duration" ? "detected.badDuration" : "detected.inFuture"));
    setBusy(true);
    setError(null);
    const r = await saveDetected(actionCtx(), d, { ...w, type });
    setBusy(false);
    if (r !== "saved") return setError(t(r === "denied" ? "detected.denied" : "detected.failed"));
    goBack();
    toast.success(t("detected.saved"));
  };
  const remove = async () => {
    setBusy(true);
    try {
      await dismissDetected(actionCtx(), d);
    } catch {
      setBusy(false);
      return setError(t("detected.removeFailed"));
    }
    goBack();
    toast.success(t("detected.removed"));
  };

  const footer = removing ? (
    <>
      <Text className={CAPTION}>{t("detected.removeAsk")}</Text>
      {!!error && <FormAlert>{error}</FormAlert>}
      <Button disabled={busy} onPress={() => void remove()}>{t("detected.remove")}</Button>
      <Button variant="outline-pill" disabled={busy} onPress={() => setRemoving(false)}>{t("actions.cancel", { ns: "common" })}</Button>
    </>
  ) : (
    <>
      {!!error && <FormAlert>{error}</FormAlert>}
      <Button disabled={busy} onPress={() => void save()}>{t("detected.save")}</Button>
      <Button variant="outline-pill" disabled={busy} onPress={() => { setError(null); setRemoving(true); }}>{t("detected.notActivity")}</Button>
    </>
  );
  return (
    <TaskPage title={t("detected.pageTitle")} footer={footer}>
      <View className="gap-6 pt-2">
        <View className="gap-1">
          <Text className={LABEL}>{t("detected.line", { label: DETECTED_LABEL[d.kind], hr: d.avgHr })}</Text>
          <Text className={CAPTION}>{`${clock(d.start, timeZone)} - ${clock(d.end, timeZone)}`}</Text>
          <Text className={CAPTION}>{t("detected.note")}</Text>
        </View>
        <Field label={t("detected.type")}>
          {/* Tapping the chosen chip clears it in Chips; here one type is always chosen. */}
          <Chips label={t("detected.type")} options={WORKOUT_TYPES.map((k) => [k, activityName(k)] as const)} value={type} onChange={(v) => v && setType(v as WorkoutType)} />
        </Field>
        <Field label={t("detected.start")}>
          <DateTimeField label={t("detected.start")} mode="datetime" value={form.at} max={wallNow(timeZone)} onChange={(at) => edit({ at })} />
        </Field>
        <Field label={t("detected.duration")} hint={t("detected.minutes")}>
          <Input accessibilityLabel={t("detected.duration")} keyboardType="number-pad" maxLength={4} value={form.minutes} onChangeText={(minutes) => edit({ minutes })} />
        </Field>
      </View>
    </TaskPage>
  );
}
