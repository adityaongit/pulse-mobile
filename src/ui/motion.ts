import { Easing, Keyframe } from "react-native-reanimated";

/** Motion durations in ms (spec §2.7), for animations a class cannot express. */
export const DURATION = {
  /** Press, tab lens, switches, chevrons and exits: the web's duration-150. */
  fast: 150,
  /** Disclosures and the calendar: the web's duration-200. */
  base: 200,
  /** The header's collapse (spec §4.3, 220 ms). */
  collapse: 220,
  /** Arrivals: the toast and the done screen. */
  enter: 300,
  /** A dashboard row lifting under the finger. */
  lift: 120,
  /** Info card and menu in, and out (spec §2.7 "Overlay in / out"). */
  overlayIn: 320,
  overlayOut: 200,
  /** The dial's sweep (spec §2.7 "Dial fill"). */
  dial: 700,
  /** Mini rings and the charts' first draw (spec §2.7 "Mini ring fill", "Chart draw"). */
  draw: 500,
} as const;

/** The web's easings (globals.css `--ease-standard`, `--ease-out-expo`, `--ease-in-quick`). */
export const EASE = {
  standard: Easing.bezier(0.2, 0, 0, 1),
  outExpo: Easing.bezier(0.16, 1, 0.3, 1),
  inQuick: Easing.bezier(0.4, 0, 1, 1),
  /** Recharts' `animationEasing="ease-out"`, which the dial sweep and the chart draw keep (spec §2.7). */
  out: Easing.bezier(0, 0, 0.58, 1),
};

/**
 * A centred card arriving (spec §2.7 "Info card open"): scale 0.96 → 1 over 320 ms ease-out-expo. The native modal's
 * own fade carries the opacity in and out, so the card only scales. Reduced motion: Reanimated skips it.
 */
export const POP_IN = new Keyframe({
  0: { transform: [{ scale: 0.96 }] },
  100: { transform: [{ scale: 1 }], easing: EASE.outExpo },
}).duration(DURATION.overlayIn);
