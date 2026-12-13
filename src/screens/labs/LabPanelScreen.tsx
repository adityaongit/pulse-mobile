// One blood panel `/labs/<id>`: its results by group, each against the report's range (else a guideline's), with
// Edit and Delete. Pulse-only.
import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { deleteLabPanel } from "@/actions/labs";
import { DAY, formatDay } from "@/lib/format";
import { getLabPanel, type MarkerRow } from "@/queries/labs";
import { ConfirmDialog } from "@/screens/settings/controls";
import { LoadError } from "@/screens/trends/parts";
import { useScreen } from "@/screens/useScreen";
import { actionCtx, dataChanged } from "@/state/app";
import { Button } from "@/ui/Button";
import { haptic } from "@/ui/haptics";
import { goBack, push } from "@/ui/navigate";
import { DetailShell } from "@/ui/shells/DetailShell";
import { EmptyState } from "@/ui/shells/EmptyState";
import { MORE_COLUMN } from "@/ui/shells/LinkList";
import { Text } from "@/ui/Text";
import { toast } from "@/ui/Toast";
import { BODY, FlagChip, Group, NOTE, rangeText, Row, valueText } from "./parts";

function rangeLine(r: MarkerRow, t: ReturnType<typeof useTranslation<"labs">>["t"]): string | null {
  if (!r.range) return r.key && r.value2 == null ? t("panel.unitUnknown") : null;
  const range = `${rangeText(r.range.low, r.range.high)} ${r.range.unit}`;
  return r.range.src === "report" ? t("panel.rangeReport", { range }) : t("panel.rangeGuide", { source: t(`source.${r.range.src}` as "source.ada"), range });
}

export function LabPanelScreen() {
  const { t } = useTranslation("labs");
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data: vm, error, reload } = useScreen((ctx) => getLabPanel(ctx, id ?? ""), ["labPanel", id]);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  if (error && vm === undefined) return <LoadError title={t("title")} reload={reload} />;
  if (vm === null) return <DetailShell title={t("title")} primary={<EmptyState body={t("panel.notFound")} />} />;

  const remove = async () => {
    if (!vm) return;
    setPending(true);
    const r = await deleteLabPanel(actionCtx(), vm.id).catch(() => ({ ok: false as const, error: t("form.saveFailed") }));
    setPending(false);
    if (!r.ok) {
      haptic.error();
      return setFailed(r.error);
    }
    setConfirm(false);
    dataChanged();
    goBack();
    toast.success(t("panel.deleted"));
  };

  const fasting = vm ? (vm.fasting === true ? t("panel.fasting") : vm.fasting === false ? t("panel.notFasting") : t("panel.fastingUnknown")) : "";
  return (
    <>
      <DetailShell
        title={vm ? formatDay(vm.day, DAY.full) : t("title")}
        subtitle={vm ? [vm.lab, fasting].filter(Boolean).join(" · ") : undefined}
        loading={!vm}
        primary={
          vm && (
            <View className={MORE_COLUMN}>
              {vm.groups.map((g) => (
                <Group key={g.group} title={t(`group.${g.group}`)}>
                  {g.markers.map((r, i) => (
                    <Row
                      key={`${r.key ?? r.label}-${i}`}
                      label={r.label}
                      description={rangeLine(r, t)}
                      href={r.key && r.value2 != null ? `/labs/marker/${r.key}` : undefined}
                      aside={
                        <View className="shrink-0 items-end gap-1">
                          <Text className="font-numeric text-[15px] font-bold leading-5 tabular-nums">
                            {valueText(r.value, 3, r.cmp)} <Text className="text-xs font-medium text-muted-foreground">{r.unit}</Text>
                          </Text>
                          <FlagChip flag={r.flag} />
                        </View>
                      }
                    />
                  ))}
                </Group>
              ))}
              {!!vm.note && (
                <Group title={t("panel.note")}>
                  <Text className={BODY}>{vm.note}</Text>
                </Group>
              )}
              {!vm.readOnly && (
                <View className="gap-2">
                  <Button variant="secondary" onPress={() => push(`/labs/add?id=${vm.id}`)}>
                    {t("panel.edit")}
                  </Button>
                  <Button variant="outline" haptic textClassName="text-recovery-red-text" onPress={() => (setFailed(null), setConfirm(true))}>
                    {t("panel.delete")}
                  </Button>
                </View>
              )}
              <Text className={NOTE}>{t("list.privacy")}</Text>
            </View>
          )
        }
      />
      <ConfirmDialog
        open={confirm}
        title={t("panel.deleteTitle")}
        description={t("panel.deleteBody")}
        error={failed}
        confirmLabel={t("panel.delete")}
        pendingLabel={t("panel.deleting")}
        pending={pending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => void remove()}
      />
    </>
  );
}
