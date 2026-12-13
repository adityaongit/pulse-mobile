// An ECG reading's trace: rows of 5 seconds on a grid of 0.2 s by 0.5 mV, drawn in the proportions of ECG paper
// (25 mm/s, 10 mm/mV). Each pixel column draws the lowest and highest sample it covers, so no beat is lost to the
// screen's width. The trace is stored as Int16 samples (src/google/waveform.ts); a sample / scale is millivolts.
import { useMemo, useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import Svg, { Line, Path } from "react-native-svg";
import { decodeWaveform } from "@/google/waveform";
import type { EcgTrace } from "@/queries/heartRhythmExtras";
import { alpha } from "@/ui/color";
import { useTheme } from "@/ui/theme";
import { MV_TO_S, rangeMv, ROW_S, stripPaths } from "./ecgGeometry";

export function EcgStrip({ trace }: { trace: EcgTrace }) {
  const { t } = useTranslation("googleHealth");
  const { c } = useTheme();
  const [w, setW] = useState(0);
  const samples = useMemo(() => decodeWaveform(trace.waveform), [trace.waveform]);
  const geometry = useMemo(() => {
    if (!samples?.length || w <= 0) return null;
    const [lo, hi] = rangeMv(samples, trace.scale);
    const pxPerS = w / ROW_S;
    const pxPerMv = pxPerS * MV_TO_S;
    const xs = Array.from({ length: Math.round(ROW_S / 0.2) + 1 }, (_, i) => i * 0.2 * pxPerS);
    const ys: number[] = [];
    for (let mv = Math.ceil(lo * 2) / 2; mv <= hi + 1e-9; mv += 0.5) ys.push((hi - mv) * pxPerMv);
    return { xs, ys, height: Math.ceil((hi - lo) * pxPerMv), paths: stripPaths(samples, trace.hz, trace.scale, Math.floor(w), hi, pxPerMv) };
  }, [samples, trace.hz, trace.scale, w]);
  if (!samples?.length) return null;
  const grid = c["recovery-red"];
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={t("ecg.traceLabel", { seconds: Math.round(samples.length / trace.hz) })} className="gap-1.5" onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {geometry?.paths.map((d, r) => (
        <Svg key={r} width={w} height={geometry.height}>
          {geometry.xs.map((x, i) => (
            <Line key={`x${i}`} x1={x} x2={x} y1={0} y2={geometry.height} stroke={alpha(grid, i % 5 === 0 ? 0.3 : 0.12)} strokeWidth={1} />
          ))}
          {geometry.ys.map((y, i) => (
            <Line key={`y${i}`} x1={0} x2={w} y1={y} y2={y} stroke={alpha(grid, 0.12)} strokeWidth={1} />
          ))}
          <Path d={d} stroke={c.foreground} strokeWidth={1.25} fill="none" strokeLinejoin="round" />
        </Svg>
      ))}
    </View>
  );
}
