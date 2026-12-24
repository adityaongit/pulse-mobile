import { useTranslation } from "react-i18next";
import { useEffect, useState, type ComponentProps } from "react";
import { View } from "react-native";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import type { Tabs } from "expo-router";
import { HeartPulse, Menu, NotebookPen, type LucideIcon } from "lucide-react-native";
import { alpha } from "../color";
import { Glass } from "../Glass";
import { haptic } from "../haptics";
import { Gradient } from "../Gradient";
import { HomeChart } from "../icons";
import { LiveWorkoutBar } from "./LiveWorkoutBar";
import { Icon } from "../Icon";
import { Text } from "../Text";
import { useTheme } from "../theme";
import { CheckInAction } from "./CheckInAction";
import { TAB_BAR_HEIGHT, useTabBarBottom } from "./layout";
import { Press } from "../Press";
import { DURATION } from "../motion";
import { GLASS_RADIUS } from "../radius";
import { useJournalShown } from "@/state/journalShown";

/** The lens and each tab sit 4 px inside the bar (rounded-[18px] on the tabs, which a class must spell out). */
const LENS_RADIUS = GLASS_RADIUS - 4;

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0];

// Home, Health, Journal, More, as WHOOP's bar (an activity starts from Home, docs/workout-tracker/whoop-ui.md). The
// route file of each is app/(tabs)/<route>.tsx.
export const TABS: { route: string; labelKey: "tabs.home" | "tabs.health" | "tabs.journal" | "tabs.more"; icon: LucideIcon }[] = [
  { route: "index", labelKey: "tabs.home", icon: HomeChart },
  { route: "health", labelKey: "tabs.health", icon: HeartPulse },
  { route: "journal", labelKey: "tabs.journal", icon: NotebookPen },
  { route: "more", labelKey: "tabs.more", icon: Menu },
];

/**
 * The active item's lens: one element that slides between items (150 ms), a soft pool of light that is brightest at the
 * item's lower edge, as sampled under the reference app's active tab.
 */
function Lens({ index, itemWidth }: { index: number; itemWidth: number }) {
  const { c } = useTheme();
  const x = useSharedValue(index * itemWidth);
  useEffect(() => {
    x.value = withTiming(index * itemWidth, { duration: DURATION.fast });
  }, [index, itemWidth, x]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }], opacity: index < 0 ? 0 : 1 }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 4, top: 4, bottom: 4, width: itemWidth, borderRadius: LENS_RADIUS, overflow: "hidden" }, style]}>
      <Gradient from={alpha(c.foreground, 0.02)} to={alpha(c.foreground, 0.16)} angle="y" />
    </Animated.View>
  );
}

/** Phone tab bar: a 62 px glass squircle with five destinations, for expo-router's <Tabs tabBar>. */
function Bar({ state, navigation, current: shown, tabs }: TabBarProps & { current: number; tabs: typeof TABS }) {
  const { t } = useTranslation(["ui", "workouts"]);
  const [width, setWidth] = useState(0);
  // The tapped tab lights up (lens, icon, label) in its own small render; the tab's screen renders a frame later. One
  // render for both would hold the feedback until the whole screen had rendered.
  const [tapped, setTapped] = useState<number | null>(null);
  if (tapped !== null && tapped === shown) setTapped(null);
  // The tab under a finger sliding along the bar: the lens follows it, and letting go opens it.
  const [dragged, setDragged] = useState<number | null>(null);
  const current = dragged ?? tapped ?? shown;
  const itemWidth = Math.max(0, (width - 8) / tabs.length);
  const go = (i: number) => {
    const route_ = state.routes.find((r) => r.name === tabs[i].route);
    if (!route_) return;
    const event = navigation.emit({ type: "tabPress", target: route_.key, canPreventDefault: true });
    if (i !== shown && !event.defaultPrevented) {
      setTapped(i);
      requestAnimationFrame(() => navigation.navigate(route_.name));
    }
  };
  const over = (i: number) => {
    if (i !== current) haptic.select();
    setDragged(i);
  };
  const end = (i: number) => {
    setDragged(null);
    go(i);
  };
  const last = tabs.length - 1;
  const at = (x: number) => {
    "worklet";
    return Math.min(last, Math.max(0, Math.floor((x - 4) / itemWidth)));
  };
  const slide = Gesture.Pan()
    .enabled(itemWidth > 0)
    .activeOffsetX([-10, 10])
    .onUpdate((e) => runOnJS(over)(at(e.x)))
    .onEnd((e) => runOnJS(end)(at(e.x)))
    .onFinalize((_e, ok) => {
      if (!ok) runOnJS(setDragged)(null);
    });
  return (
    <GestureDetector gesture={slide}>
    <View style={{ flex: 1, minWidth: 0 }}>
    <Glass radius={GLASS_RADIUS} accessibilityRole="tablist" accessibilityLabel={t("tabs.primary")} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: TAB_BAR_HEIGHT, padding: 4 }}>
      {width > 0 && <Lens index={current} itemWidth={itemWidth} />}
      <View className="h-full flex-row">
        {tabs.map(({ route, labelKey, icon }, i) => {
          const label = t(labelKey);
          const on = i === current;
          return (
            <Press
              activeScale={0.96}
              key={route}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: on }}
              onPress={() => {
                if (!on) haptic.select();
                go(i);
              }}
              className="h-full min-w-0 flex-1 items-center justify-center gap-0.5 rounded-[18px]"
            >
              <Icon icon={icon} size={26} tone={on ? "foreground" : "muted-foreground"} strokeWidth={1.6} />
              <Text numberOfLines={1} className={on ? "text-[11px] font-semibold leading-[13px] text-foreground" : "text-[11px] font-semibold leading-[13px] text-muted-foreground"}>{label}</Text>
            </Press>
          );
        })}
      </View>
    </Glass>
    </View>
    </GestureDetector>
  );
}

/**
 * The tab bar and the round action, floating over the content at the bottom of the screen (tab roots), exactly as the
 * web's (spec §4.2). Their glass blurs the screen in view on iOS; Android draws the glass fill opaque (Glass).
 */
export function TabBar(props: TabBarProps) {
  const bottom = useTabBarBottom();
  const route = props.state.routes[props.state.index];
  // Settings › App can hide the Journal (src/state/journalShown.ts); its tab goes and the others widen.
  const journal = useJournalShown();
  const tabs = journal ? TABS : TABS.filter((t) => t.route !== "journal");
  const current = tabs.findIndex((t) => t.route === route?.name);
  return (
    <View pointerEvents="box-none" className="absolute inset-x-3 gap-2" style={{ bottom }}>
      <LiveWorkoutBar />
      <View pointerEvents="box-none" className="flex-row justify-end gap-2">
        <Bar {...props} current={current} tabs={tabs} />
        <CheckInAction />
      </View>
    </View>
  );
}
