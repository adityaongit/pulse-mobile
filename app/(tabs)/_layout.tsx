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
  // `sceneStyle`: the ground behind a tab while it switches, not the navigation theme's default. The switch is a fade
  // through (native driver): the old tab is gone by half way and the new one fades in over the second half, moving its
  // last few pixels toward the tapped side. Under the decelerating ease the old tab is gone in about a quarter of the
  // time and the new one takes the rest. The cross-fade before (`shift`) showed both pages at half opacity at once.
  // 120 ms: at 300 ms the new tab was still fading in long after the tap, which read as a slow app however smooth the
  // frames were. A platform tab bar swaps its page at once.
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: c.background },
        transitionSpec: { animation: "timing", config: { duration: 120, easing: Easing.bezier(0.2, 0, 0, 1) } },
        sceneStyleInterpolator: ({ current }) => ({
          sceneStyle: {
            opacity: current.progress.interpolate({ inputRange: [-1, -0.5, 0, 0.5, 1], outputRange: [0, 0, 1, 0, 0] }),
            transform: [{ translateX: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [-40, 0, 40] }) }],
          },
        }),
      }}
    >
      <Tabs.Screen name="index" options={{ title: t("tabs.home") }} />
      <Tabs.Screen name="health" options={{ title: t("tabs.health") }} />
      <Tabs.Screen name="journal" options={{ title: t("tabs.journal") }} />
      <Tabs.Screen name="more" options={{ title: t("tabs.more") }} />
    </Tabs>
  );
}
