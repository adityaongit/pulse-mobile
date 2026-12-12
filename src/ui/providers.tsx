import { workoutRecorder } from "@/live/workoutRecorder";
import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { vars } from "nativewind";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { ReducedMotionConfig, ReduceMotion } from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { todayIn } from "@/lib/url";
import { LiveBleProvider } from "@/state/liveBle";
import { LiveHrTicker } from "@/state/liveHr";
import { ShellCalendarProvider } from "./shells/ShellStatus";
import { usePureBlack } from "./theme";
import { ToastHost } from "./Toast";

/**
 * What the kit's components need above them, once, at the root:
 * - GestureHandlerRootView: gestures (chart scrubbing) only work inside one.
 * - ReducedMotionConfig: the system's reduced-motion setting for every Reanimated animation, said once.
 * - SafeAreaProvider: the headers and the check-in button read the notch and home-indicator insets (each screen shell nests its own, see ScreenScroll).
 * - ShellCalendarProvider: today, the first day with data and the time zone, for the date switcher and the charts. The
 *   value here is the device's today with no first day; the data layer replaces it once the database is read.
 * - LiveBleProvider: live heart rate over Bluetooth (src/state/liveBle.tsx), display-only.
 * - LiveHrTicker: the minute-by-minute Health Connect heart-rate read (src/state/liveHr.tsx); renders nothing.
 */
export function AppProviders({ children }: { children: ReactNode }) {
  useEffect(() => workoutRecorder.mount(), []);
  const [calendar] = useState(() => ({ today: todayIn() }));
  // AMOLED black: global.css's `.pure-black` sets the black tokens for every view below. ROOT_VARS gives this view a
  // variable from the first render, so NativeWind wraps it in its variable provider once and the class later only
  // changes values; otherwise adding the class swaps the root view's type and remounts the app, losing the navigation
  // context. It is a style, not a class: NativeWind drops a class's variable that no class reads.
  const black = usePureBlack();
  return (
    <GestureHandlerRootView style={styles.root}>
      {/* Every Reanimated animation follows the system's "Remove animations" (spec §2.7 reduced motion). */}
      <ReducedMotionConfig mode={ReduceMotion.System} />
      <View className={black ? "pure-black flex-1" : "flex-1"} style={ROOT_VARS}>
        <SafeAreaProvider>
          <ShellCalendarProvider value={calendar}>
            <LiveBleProvider>{children}</LiveBleProvider>
            <ToastHost />
            <LiveHrTicker />
          </ShellCalendarProvider>
        </SafeAreaProvider>
      </View>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
const ROOT_VARS = vars({ "--ground-root": 1 });
