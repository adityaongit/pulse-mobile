// Pulse's own muscle map: an abstract front and back figure of rounded shapes, each muscle group shaded by how much of
// its usual load is still fading, or how much of a session's load it took (one hue, deeper for more). Drawn here; no
// other app's artwork.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import Svg, { Circle, Ellipse, G, Rect } from "react-native-svg";
import type { Muscle } from "@/core/algorithms/muscularLoad";
import { alpha } from "@/ui/color";
import { CAPTION } from "@/ui/metrics/primitives";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";

type Shape = { kind: "e"; cx: number; cy: number; rx: number; ry: number } | { kind: "r"; x: number; y: number; w: number; h: number; r: number };
const e = (cx: number, cy: number, rx: number, ry: number): Shape => ({ kind: "e", cx, cy, rx, ry });
const r = (x: number, y: number, w: number, h: number, rr = 6): Shape => ({ kind: "r", x, y, w, h, r: rr });
const pair = (cx: number, cy: number, rx: number, ry: number) => [e(60 - cx, cy, rx, ry), e(60 + cx, cy, rx, ry)];

/** The body behind the muscles: torso, arms and legs (viewBox 0 0 120 230). */
const SILHOUETTE: Shape[] = [r(40, 34, 40, 82, 14), ...pair(30, 80, 8, 34), ...pair(14, 156, 12, 58), r(54, 28, 12, 10, 4)];

const FRONT: [Muscle, Shape[]][] = [
  ["shoulders", pair(24, 46, 9, 8)],
  ["chest", [r(42, 44, 17, 20, 8), r(61, 44, 17, 20, 8)]],
  ["biceps", pair(30, 70, 6, 12)],
  ["forearms", pair(33, 100, 5, 14)],
  ["abs", [r(51, 67, 18, 38, 7)]],
  ["obliques", pair(15, 86, 4, 14)],
  ["quads", pair(14, 140, 9, 24)],
  ["adductors", pair(5, 128, 4, 14)],
  ["calves", pair(14, 192, 6, 17)],
];
const BACK: [Muscle, Shape[]][] = [
  ["upperBack", [r(44, 36, 32, 22, 9)]],
  ["shoulders", pair(24, 46, 9, 8)],
  ["lats", pair(13, 72, 8, 15)],
  ["triceps", pair(30, 70, 6, 12)],
  ["forearms", pair(33, 100, 5, 14)],
  ["lowerBack", [r(51, 86, 18, 20, 7)]],
  ["glutes", pair(9, 117, 9, 10)],
  ["hamstrings", pair(13, 148, 8, 21)],
  ["calves", pair(14, 192, 7, 16)],
];

function ShapeOf({ s, fill }: { s: Shape; fill: string }) {
  return s.kind === "e" ? <Ellipse cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} fill={fill} /> : <Rect x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r} fill={fill} />;
}

/** Each muscle's shade, 0 (light) to 1 (deep); null or missing draws it grey. */
export type MapDepth = Partial<Record<Muscle, number | null>>;

function Figure({ parts, depth, label }: { parts: [Muscle, Shape[]][]; depth: MapDepth; label: string }) {
  const { c } = useTheme();
  const fill = (m: Muscle) => {
    const d = depth[m];
    return d == null ? alpha(c.foreground, 0.1) : alpha(c.strain, 0.18 + 0.82 * Math.min(1, Math.max(0, d)));
  };
  return (
    <View className="flex-1 items-center gap-1">
      <Svg width="100%" height={200} viewBox="0 0 120 230">
        <G>
          <Circle cx={60} cy={16} r={12} fill={alpha(c.foreground, 0.06)} />
          {SILHOUETTE.map((s, i) => (
            <ShapeOf key={i} s={s} fill={alpha(c.foreground, 0.05)} />
          ))}
          {parts.flatMap(([m, shapes]) => shapes.map((s, i) => <ShapeOf key={`${m}-${i}`} s={s} fill={fill(m)} />))}
        </G>
      </Svg>
      <Text className={CAPTION}>{label}</Text>
    </View>
  );
}

/** Front and back with a legend; `summary` is what a screen reader hears in place of the drawing. */
export function MuscleMap({ depth, legend, summary }: { depth: MapDepth; legend: { light: string; deep: string; none: string }; summary: string }) {
  const { t } = useTranslation("strength");
  const { c } = useTheme();
  return (
    <View accessible accessibilityLabel={summary} className="gap-3">
      <View className="flex-row gap-2">
        <Figure parts={FRONT} depth={depth} label={t("page.front")} />
        <Figure parts={BACK} depth={depth} label={t("page.back")} />
      </View>
      <View className="flex-row flex-wrap justify-center gap-x-4 gap-y-1">
        {(
          [
            [alpha(c.strain, 0.18), legend.light],
            [alpha(c.strain, 1), legend.deep],
            [alpha(c.foreground, 0.1), legend.none],
          ] as const
        ).map(([color, label]) => (
          <View key={label} className="flex-row items-center gap-1.5">
            <View className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
            <Text className={CAPTION}>{label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
