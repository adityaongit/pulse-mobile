import { useCallback } from "react";
import { useFocusEffect } from "expo-router";
import { useScreenReady } from "@/ui/shells/useScreenReady";
import { loadHref } from "./routes";
import { whenIdle } from "./useScreen";

/**
 * Loads what the screens behind `hrefs` read while this screen is in view and settled, one per idle moment of the JS
 * thread, so each opens with its content. For a hub whose links are known up front (the Health tab); Home lists its own.
 * `hrefs` must keep its identity between renders (a module constant).
 */
export function useWarmLinks(hrefs: readonly string[]) {
  const ready = useScreenReady();
  useFocusEffect(useCallback(() => (ready ? whenIdle(hrefs.map((href) => () => loadHref(href))) : undefined), [ready, hrefs]));
}
