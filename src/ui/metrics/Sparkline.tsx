import { useId, useState } from "react";
import { View } from "react-native";
import Svg, { Circle, Defs, Line, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { areaPath, linePath } from "../charts/geometry";
import { alpha, parseColor } from "../color";
import { cn } from "../cn";
import { Text } from "../Text";
import { useTheme } from "../theme";

/**
 * A small line of recent values (oldest first) with the normal range shaded and the latest value dotted, as Bevel puts
 * in every tile. Gaps (null) break the line. The web stretches an SVG and keeps its stroke width with
 * non-scaling-stroke; here the box is measured and the line drawn in real pixels, which needs no such trick.
 * `color` is a colour string (resolve a token with `useTheme()`). `now` draws WHOOP's live line: it fades in from the
 * left, glows down to the foot, and ends in a white dot on a dashed vertical line, inset so the dot is never clipped.
 * `grid` puts WHOOP's grid behind the line (and only the line, not the caption).
 */
export function Sparkline({ values, band, color, caption, className, now, grid }: { values: (number | null)[]; band?: { low: number; high: number } | null; color?: string; caption?: string; className?: string; now?: boolean; grid?: boolean }) {
  const { c } = useTheme();
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [box, setBox] = useState({ w: 0, h: 0 });
  const stroke = color ?? c["foreground-secondary"];
  const xs = values.flatMap((v) => (v === null ? [] : [v]));
  if (xs.length < 2) return null;
  const lo = Math.min(...xs, band?.low ?? Infinity);
  const hi = Math.max(...xs, band?.high ?? -Infinity);
  const pad = (hi - lo || 1) * 0.12;
  const { w, h } = box;
  const y = (v: number) => h - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * h;
  // The dot (r 4) and its halo stay inside the box: a parent card clips what crosses its edge.
  const inset = now ? 6 : 0;
  const x = (i: number) => (values.length === 1 ? w / 2 : (i / (values.length - 1)) * (w - inset));
  const lastI = values.findLastIndex((v) => v !== null);
  const pts = values.map((v, i) => ({ x: x(i), y: v === null ? null : y(v) }));
  return (
    <View accessibilityElementsHidden className={cn("gap-1", className)}>
      <View className="min-h-0 flex-1" onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {grid && <GridBackdrop />}
        {w > 0 && h > 0 && (
          <Svg width={w} height={h} style={{ overflow: "visible" }}>
            {band && (
              <>
                <Rect x={0} y={y(band.high)} width={w} height={Math.max(0, y(band.low) - y(band.high))} fill={alpha(c.foreground, 0.05)} />
                {[band.high, band.low].map((v) => (
                  <Line key={v} x1={0} x2={w} y1={y(v)} y2={y(v)} stroke={c["chart-grid"]} strokeDasharray="3 3" strokeWidth={1} />
                ))}
              </>
            )}
            {now ? (
              <>
                <Defs>
                  <LinearGradient id={`fx${id}`} x1={0} y1={0} x2={w} y2={0} gradientUnits="userSpaceOnUse">
                    <Stop offset="0" stopColor={stroke} stopOpacity={0} />
                    <Stop offset="0.4" stopColor={stroke} stopOpacity={1} />
                  </LinearGradient>
                  <LinearGradient id={`fy${id}`} x1={0} y1={Math.min(...xs.map(y))} x2={0} y2={h} gradientUnits="userSpaceOnUse">
                    <Stop offset="0" stopColor={stroke} stopOpacity={0.22} />
                    <Stop offset="1" stopColor={stroke} stopOpacity={0} />
                  </LinearGradient>
                </Defs>
                <Path d={areaPath(pts, h)} fill={`url(#fy${id})`} />
                <Path d={linePath(pts)} fill="none" stroke={`url(#fx${id})`} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              </>
            ) : (
              <Path d={linePath(pts)} fill="none" stroke={stroke} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
            )}
            {now && <Line x1={x(lastI)} x2={x(lastI)} y1={0} y2={h} stroke={alpha(c.foreground, 0.45)} strokeDasharray="3 4" strokeWidth={1} />}
            {!now && <Circle cx={x(lastI)} cy={y(values[lastI]!)} r={6} fill={c.card} />}
            <Circle cx={x(lastI)} cy={y(values[lastI]!)} r={4} fill={now ? c.foreground : stroke} />
          </Svg>
        )}
      </View>
      {!!caption && <Text className="text-right text-[10px] font-semibold uppercase leading-3 tracking-[0.06em] text-muted-foreground">{caption}</Text>}
    </View>
  );
}

/**
 * WHOOP's grid: square hairline cells in the `live-grid` token, centred in the box and fading out from the middle
 * to every edge. Absolute: put it first inside a `relative` box. Hidden from screen readers. The token's alpha goes
 * to `stopOpacity`: an rgba stop colour loses its alpha on Android.
 */
export function GridBackdrop({ cell = 14 }: { cell?: number }) {
  const { c } = useTheme();
  const id = `grid${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [box, setBox] = useState({ w: 0, h: 0 });
  const { w, h } = box;
  const [r, g, b, a] = parseColor(c["live-grid"]);
  const rgb = `rgb(${r}, ${g}, ${b})`;
  let d = "";
  for (let x = (w % cell) / 2; x <= w; x += cell) d += `M${x} 0V${h}`;
  for (let y = (h % cell) / 2; y <= h; y += cell) d += `M0 ${y}H${w}`;
  return (
    <View pointerEvents="none" accessibilityElementsHidden className="absolute inset-0" onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {w > 0 && h > 0 && (
        <Svg width={w} height={h}>
          <Defs>
            <RadialGradient id={id} cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={rgb} stopOpacity={a} />
              <Stop offset="0.7" stopColor={rgb} stopOpacity={a * 0.6} />
              <Stop offset="1" stopColor={rgb} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Path d={d} stroke={`url(#${id})`} strokeWidth={0.75} />
        </Svg>
      )}
    </View>
  );
}
