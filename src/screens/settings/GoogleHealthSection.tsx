// Settings › Data source › Google Health: connect the Google Health API for ECG readings and irregular rhythm
// notifications (Health Connect carries neither), fetch now, disconnect, remove the records. src/state/google.ts.
import { useState } from "react";
import { Linking, View } from "react-native";
import { useTranslation } from "react-i18next";
import { ago } from "@/lib/format";
import { useScreen } from "@/screens/useScreen";
import { appState, appStore, dataChanged } from "@/state/app";
import { connectGoogle, disconnectGoogle, googleSupported, syncGoogleNow, useGoogleStatus } from "@/state/google";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { haptic } from "@/ui/haptics";
import { SectionShell } from "@/ui/shells/SectionShell";
import { Text } from "@/ui/Text";
import { toast } from "@/ui/Toast";
import { BODY, ConfirmDialog, HINT, ROW, ROW_LABEL, ROW_RULE, SmallButton } from "./controls";

const SIGNUP = "https://fitbit.google.com/auth/signup";

export function GoogleHealthSection({ now }: { now: number }) {
  const { t } = useTranslation("googleHealth");
  const g = useGoogleStatus();
  const { data: records } = useScreen(async (ctx) => (await ctx.store.healthRecords()).length, ["googleRecords"]);
  const [asking, setAsking] = useState<"disconnect" | "remove" | null>(null);
  const [pending, setPending] = useState(false);
  const tz = () => appState().profile?.timeZone ?? "UTC";

  const after = (r: Awaited<ReturnType<typeof connectGoogle>>) => {
    if (!r) return;
    if (r.ok) {
      haptic.success();
      dataChanged();
      toast.success(t("fetched", { count: r.ecg + r.irn }));
    } else if (r.problem !== "cancelled") {
      haptic.error();
      toast.error(t(`problem.${r.problem}`));
    }
  };

  const line = g.busy ? (g.connected ? t("fetching") : t("connecting")) : !g.connected ? t("notConnected") : g.lastFetchedAt ? t("fetchedAgo", { ago: ago(g.lastFetchedAt * 1000, Math.max(now, g.lastFetchedAt * 1000)) }) : t("connected");

  return (
    <SectionShell variant="card" title={t("title")}>
      <View className="gap-1">
        <Text className="text-[15px] font-semibold leading-[22px]">{t("what")}</Text>
        <Text className={cn(HINT, "tabular-nums", g.problem && "text-warning-text")}>{line}</Text>
      </View>
      {!g.connected && <Text className={cn(BODY, "mt-3")}>{t("intro")}</Text>}
      {g.connected && !!g.counts && <Text className={cn(HINT, "mt-1")}>{t("counts", { ecg: g.counts.ecg, irn: g.counts.irn })}</Text>}
      {!!g.problem && (
        <View className="mt-3 gap-2">
          <Text className={BODY}>{t(`problem.${g.problem}`)}</Text>
          {g.problem === "not_linked" && (
            <Button variant="secondary" size="sm" className="self-start" onPress={() => void Linking.openURL(SIGNUP)}>
              {t("linkProfile")}
            </Button>
          )}
        </View>
      )}
      {!googleSupported() ? (
        <Text className={cn(HINT, "mt-3")}>{t("unsupported")}</Text>
      ) : !g.connected ? (
        <Button className="mt-4" disabled={g.busy} onPress={() => void connectGoogle(appStore(), tz()).then(after)}>
          {g.busy ? t("connecting") : t("connect")}
        </Button>
      ) : (
        <View className="mt-4 flex-row gap-2">
          <Button variant="secondary" className="flex-1" disabled={g.busy} onPress={() => void syncGoogleNow(appStore(), tz()).then(after)}>
            {g.busy ? t("fetching") : t("syncNow")}
          </Button>
          <Button variant="outline" className="flex-1" disabled={g.busy} onPress={() => setAsking("disconnect")}>
            {t("disconnect")}
          </Button>
        </View>
      )}
      <Text className={cn(HINT, "mt-3")}>{t("wellness")}</Text>
      {!g.connected && !!records && (
        <View className={cn(ROW, ROW_RULE, "mt-3")}>
          <View className="min-w-0 flex-1">
            <Text className={ROW_LABEL}>{t("removeRecords")}</Text>
            <Text className={HINT}>{t("records", { count: records })}</Text>
          </View>
          <SmallButton label={t("remove")} onPress={() => setAsking("remove")} />
        </View>
      )}
      <ConfirmDialog
        open={asking === "disconnect"}
        title={t("disconnectTitle")}
        description={t("disconnectBody")}
        confirmLabel={t("disconnectKeep")}
        pendingLabel={t("disconnectKeep")}
        pending={pending}
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          setPending(true);
          void disconnectGoogle(appStore(), false).then(({ revoked }) => {
            setPending(false);
            setAsking(null);
            dataChanged();
            if (revoked) toast.success(t("disconnected"));
            else toast.error(t("notRevoked"));
          });
        }}
      />
      <ConfirmDialog
        open={asking === "remove"}
        title={t("removeTitle")}
        description={t("removeBody")}
        confirmLabel={t("remove")}
        pendingLabel={t("remove")}
        pending={pending}
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          setPending(true);
          void appStore()
            .deleteHealthRecords()
            .then(() => {
              setPending(false);
              setAsking(null);
              dataChanged();
              toast.success(t("removed"));
            });
        }}
      />
    </SectionShell>
  );
}
