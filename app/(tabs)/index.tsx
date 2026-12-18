import { useCallback } from "react";
import { BackHandler, ToastAndroid } from "react-native";
import { useFocusEffect } from "expo-router";
import { useTranslation } from "react-i18next";
import { HomeScreen } from "@/screens/home/HomeScreen";

// Home, `/` (spec §7.1): the day's scores and My Day. The query and the page are src/queries/home.ts and src/screens/home.
export default function Home() {
  useBackTwiceToLeave();
  return <HomeScreen />;
}

/** The time a second Back has to leave Pulse after the first. */
const AGAIN_MS = 2000;

/**
 * Back on Home leaves Pulse only when pressed twice (#111): the first press says so in a toast, the second within two
 * seconds lets Android move the app to the background. Another tab's Back returns to Home (the tabs' default
 * `firstRoute`) and a pushed screen's pops it, so this only runs while Home is on top.
 */
function useBackTwiceToLeave() {
  const { t } = useTranslation("ui");
  useFocusEffect(
    useCallback(() => {
      let last = 0;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (Date.now() - last < AGAIN_MS) return false;
        last = Date.now();
        ToastAndroid.show(t("tabs.backAgain"), ToastAndroid.SHORT);
        return true;
      });
      return () => sub.remove();
    }, [t]),
  );
}
