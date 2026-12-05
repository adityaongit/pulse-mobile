import { useEffect } from "react";
import { Easing } from "react-native";
import { useTranslation } from "react-i18next";
import { Tabs } from "expo-router";
import { askNotificationPermission, notificationPermission } from "@/background/notify";
import { applyCheckIn } from "@/background/startup";
import { readSettings } from "@/background/settings";
import { TabBar } from "@/ui/shells/TabBar";
import { useTheme } from "@/ui/theme";

// The bottom tabs: Home, Health, Journal, More. The bar is Pulse's own floating glass bar with
// the round check-in action (src/ui/shells/TabBar.tsx), the same on iOS and Android; Expo Router's <Tabs> supplies the
// navigation state and keeps each tab's screen alive.
export default function TabsLayout() {
  const { c } = useTheme();
  const { t } = useTranslation("ui");
  // Notifications ask once the app is past onboarding (the tabs), at each start while Android may still ask: alerts and
  // the check-in reminder stay silent without it. A permission turned down for good (no more asking) is left alone.
  useEffect(() => {
    void (async () => {
      if ((await notificationPermission()) !== "undetermined") return;
      if ((await askNotificationPermission()) === "granted") await applyCheckIn(await readSettings());
    })();
  }, []);
  // `sceneStyle`: the ground behind a tab while it switches, not the navigation theme's default. `shift`: the tabs
  // cross-fade and move 50 px toward the tapped side (native driver), over the spec's base duration and standard ease.
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: c.background },
        animation: "shift",
        transitionSpec: { animation: "timing", config: { duration: 200, easing: Easing.bezier(0.2, 0, 0, 1) } },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t("tabs.home") }} />
      <Tabs.Screen name="health" options={{ title: t("tabs.health") }} />
      <Tabs.Screen name="journal" options={{ title: t("tabs.journal") }} />
      <Tabs.Screen name="more" options={{ title: t("tabs.more") }} />
    </Tabs>
  );
}
