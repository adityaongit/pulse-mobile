import { useEffect } from "react";
import { type SharedValue, useSharedValue, withTiming } from "react-native-reanimated";
import { EASE } from "./motion";

/**
 * An arc's fill share (0 to 1) that sweeps (spec §2.7): from 0 on mount, from the previous share when it changes (a day
 * step). `animate` false holds it at the share (the docked header dial, spec §11 S3). Under the system's reduced motion
 * Reanimated ends the timing at once.
 */
export function useSweep(share: number, duration: number, animate = true): SharedValue<number> {
  const p = useSharedValue(animate ? 0 : share);
  useEffect(() => {
    p.set(animate ? withTiming(share, { duration, easing: EASE.out }) : share);
  }, [p, share, duration, animate]);
  return p;
}
