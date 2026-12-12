import Animated, { useAnimatedProps } from "react-native-reanimated";
import { Path } from "react-native-svg";
import { arcPath } from "../charts/geometry";
import { useSweep } from "../useSweep";

const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * A ring's fill arc that sweeps clockwise from `from` over `sweep` degrees to `share` of it. One full-length arc with a
 * dash the length of the arc: the dash offset uncovers it, so the path is built once and only a number moves on the UI
 * thread. The gap is twice the arc, so no sliver of a second dash shows at the end.
 */
export function SweepArc({ c, r, from, sweep, share, color, width, duration, animate = true }: { c: number; r: number; from: number; sweep: number; share: number; color: string; width: number; duration: number; animate?: boolean }) {
  const len = (r * sweep * Math.PI) / 180;
  const p = useSweep(share, duration, animate);
  const props = useAnimatedProps(() => ({ strokeDashoffset: len * (1 - p.value) }));
  return <AnimatedPath d={arcPath(c, c, r, from, from + sweep)} stroke={color} strokeWidth={width} fill="none" strokeDasharray={[len, 2 * len]} animatedProps={props} />;
}
