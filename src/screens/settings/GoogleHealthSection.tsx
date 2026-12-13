// Settings › Data source › Google Health: connect the Google Health API for ECG readings and irregular rhythm
// notifications (Health Connect carries neither), fetch now, disconnect, remove the records, and what the owner's Google
// Cloud project needs for this build. src/state/google.ts, docs/google-health-api.md.
import { useState } from "react";
import { Linking, Share, View } from "react-native";
import { Share2 } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { ago } from "@/lib/format";
import { useScreen } from "@/screens/useScreen";
import { appState, appStore, dataChanged } from "@/state/app";
import { connectGoogle, disconnectGoogle, googleAndroidClient, googleSupported, syncGoogleNow, useGoogleStatus } from "@/state/google";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { haptic } from "@/ui/haptics";
import { SectionShell } from "@/ui/shells/SectionShell";
import { Text } from "@/ui/Text";
import { toast } from "@/ui/Toast";
import { BODY, ConfirmDialog, HINT, ROW, ROW_LABEL, ROW_RULE, SmallButton } from "./controls";

const SIGNUP = "https://fitbit.google.com/auth/signup";
/** Google Auth Platform's Personal mode onboarding: a project whose OAuth client only its creator's account can use. */
const PERSONAL_MODE = "https://console.cloud.google.com/auth/overview/personal";
const ENABLE_API = "https://console.cloud.google.com/apis/library/health.googleapis.com";
const open = (url: string) => void Linking.openURL(url).catch(() => {});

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
  // A first connection whose consent screen closed: Google's "Access blocked" page ends the same way, so say what it means.
  const problem = g.problem === "cancelled" && !g.connected ? t("blocked") : g.problem ? t(`problem.${g.problem}`) : null;
  const setup = googleSupported() && (!g.connected || g.problem === "setup" || g.problem === "api_off");

  return (
    <SectionShell variant="card" title={t("title")}>
      <View className="gap-1">
        <Text className="text-[15px] font-semibold leading-[22px]">{t("what")}</Text>
        <Text className={cn(HINT, "tabular-nums", g.problem && "text-warning-text")}>{line}</Text>
      </View>
      {!g.connected && <Text className={cn(BODY, "mt-3")}>{t("intro")}</Text>}
      {g.connected && !!g.counts && <Text className={cn(HINT, "mt-1")}>{t("counts", { ecg: g.counts.ecg, irn: g.counts.irn })}</Text>}
      {!!problem && (
        <View className="mt-3 gap-2">
          <Text className={BODY}>{problem}</Text>
          {g.problem === "not_linked" && (
            <Button variant="secondary" size="sm" className="self-start" onPress={() => open(SIGNUP)}>
              {t("linkProfile")}
            </Button>
          )}
          {g.problem === "api_off" && (
            <Button variant="secondary" size="sm" className="self-start" onPress={() => open(ENABLE_API)}>
              {t("enableApi")}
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
      {setup && <CloudSetup />}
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
          void disconnectGoogle().then(({ revoked }) => {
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

/**
 * What the owner's Google Cloud project needs before Connect works. Google answers "Access blocked" when an app it hasn't
 * verified asks for an account its project doesn't let in, so the OAuth client goes in a Personal mode project, as an
 * Android client for this build's package name and SHA-1: read from the installed APK, so they are right for whatever
 * key signed it.
 */
function CloudSetup() {
  const { t } = useTranslation("googleHealth");
  const [client] = useState(googleAndroidClient);
  const share = () => {
    if (client) void Share.share({ message: t("setup.shareText", { packageName: client.packageName, sha1: client.sha1.join(", ") }) }).catch(() => {});
  };
  return (
    <View className={cn(ROW_RULE, "mt-4 gap-2 pt-4")}>
      <Text className={ROW_LABEL}>{t("setup.title")}</Text>
      <Text className={BODY}>{t("setup.body")}</Text>
      <Text className={BODY}>{t("setup.steps")}</Text>
      {client && (
        <View className="mt-1 gap-2">
          <SetupValue label={t("setup.packageName")} value={client.packageName} />
          {client.sha1.map((sha1) => (
            <SetupValue key={sha1} label={t("setup.sha1")} value={sha1} />
          ))}
        </View>
      )}
      <View className="mt-2 flex-row flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onPress={() => open(PERSONAL_MODE)}>
          {t("setup.open")}
        </Button>
        {client && <SmallButton label={t("setup.share")} icon={Share2} onPress={share} />}
      </View>
    </View>
  );
}

/** A value to enter in the Cloud console; a long press selects and copies it. */
function SetupValue({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text className={HINT}>{label}</Text>
      <Text selectable className="text-[15px] leading-[22px] tabular-nums">
        {value}
      </Text>
    </View>
  );
}
