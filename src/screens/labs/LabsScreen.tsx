// Blood work `/labs`: every panel, newest first, and the ways to add one (typed, or read from a photo or PDF by the
// person's Coach provider). Pulse-only.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { DAY, formatDay } from "@/lib/format";
import { getLabs } from "@/queries/labs";
import { LoadError } from "@/screens/trends/parts";
import { useScreen } from "@/screens/useScreen";
import { Button } from "@/ui/Button";
import { CAPTION } from "@/ui/metrics/primitives";
import { push } from "@/ui/navigate";
import { DetailShell } from "@/ui/shells/DetailShell";
import { EmptyState } from "@/ui/shells/EmptyState";
import { LinkList, MORE_COLUMN, type LinkListRow } from "@/ui/shells/LinkList";
import { Text } from "@/ui/Text";

export function LabsScreen() {
  const { t } = useTranslation("labs");
  const { data: vm, error, reload } = useScreen(getLabs, ["labs"]);
  if (error && !vm) return <LoadError title={t("title")} reload={reload} />;
  const rows: LinkListRow[] = (vm?.panels ?? []).map((p) => ({
    label: formatDay(p.day, DAY.full),
    href: `/labs/${p.id}`,
    description: [t("entry.markers", { count: p.count }), p.flagged ? t("list.flagged", { count: p.flagged }) : null, p.lab, p.readOnly ? t("list.fromHealthConnect") : null].filter(Boolean).join(" · "),
  }));
  return (
    <DetailShell
      title={t("title")}
      loading={!vm}
      primary={
        <View className={MORE_COLUMN}>
          <Button onPress={() => push("/labs/add")}>{t("list.add")}</Button>
          {vm && !vm.panels.length && <EmptyState body={t("list.empty")} />}
          {rows.length > 0 && <LinkList title={t("list.panels")} rows={rows} />}
          <LinkList
            title={t("list.more")}
            rows={[
              { label: t("list.metabolic"), href: "/health/metabolic" },
              { label: t("list.trends"), href: "/trend-log" },
            ]}
          />
          <Text className={CAPTION}>{t("list.privacy")}</Text>
        </View>
      }
    />
  );
}
