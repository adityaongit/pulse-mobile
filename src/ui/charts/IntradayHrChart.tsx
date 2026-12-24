import { i18n } from "@/i18n/config";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { Circle, Group } from "@shopify/react-native-skia";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { runOnJS } from "react-native-reanimated";
import { clock, clockTick } from "@/lib/format";
import type { Metric } from "@/lib/reasons";
import { bandColor, clockTicks, hourTicks, paddedDomain } from "@/lib/charts";
import { ReasonPlaceholder } from "../metrics/ReasonPlaceholder";
import { EmptyState } from "../shells/EmptyState";
import { MetricState } from "../shells/MetricState";
import { useOptionalShellCalendar } from "../shells/ShellStatus";
import { alpha } from "../color";
import { Skeleton } from "../Skeleton";
import { Text } from "../Text";
import { useTheme } from "../theme";
import { ChartFigure, ChartLabel, DashedLine, GlowDot, GridLines, PlotCanvas, ScrubTick, TooltipCard, TooltipLine, xTickY, yTickX } from "./ChartFrame";
import { areaPath, linePath, linearScale, nearestIndex, preserveStartEnd, tickTextWidth, ticksIn } from "./geometry";
import { selectedWindow, zoomTickMinutes, type TimeWindow } from "./hrZoom";
import { bandPaint, FadeFill, StrokePath } from "./paint";
import { SpanFills, SpanHeads, zoneBands, zoneStrips, ZoneStripBars, ZoneStripLabels, type ChartSpan, type HrZone } from "./spans";

export type { ChartSpan, HrZone };

export type HrSeries = {
  /** Per-minute heart rate (epoch ms); null is a gap, never interpolated. */
  points: { t: number; bpm: number | null }[];
  zones?: HrZone[];
  spans?: ChartSpan[];
  /** Today only: the dashed "now" line. */
  now?: number;
};

export type IntradayHrChartProps = {
  data: Metric<HrSeries> | null | undefined;
  /** `day`: 200 px with 6-hourly ticks. `activity`: 180 px for one workout window. */
  variant?: "day" | "activity";
  /**
   * The day chart colours heart rate by zone only inside workouts (WHOOP's day view, on Strain); `zoned` colours the
   * whole day, for the Heart Rate page, where the heart rate itself is the subject.
   */
  zoned?: boolean;
};

const AXIS_H = 30;

function Chart({ hr, variant, zoned }: { hr: HrSeries; variant: "day" | "activity"; zoned: boolean }) {
  const { c, css } = useTheme();
  const tz = useOptionalShellCalendar()?.timeZone;
  // Drag across the plot to select a time range; releasing zooms into it (again, for a narrower range).
  // A tap still pins a reading, and a double tap or the chip on the chart returns to the whole window.
  // Zoom and pin carry the window's first timestamp as an anchor, so a new day (or activity) starts
  // unzoomed and unpinned while a live reload of the same one keeps both.
  const [pin, setPin] = useState<{ anchor: number; x: number } | null>(null);
  const [zoomState, setZoomState] = useState<{ anchor: number; window: TimeWindow } | null>(null);
  const [selection, setSelection] = useState<{ a: number; b: number } | null>(null);
  const first = hr.points[0]?.t ?? 0;
  const last = hr.points.at(-1)?.t ?? 0;
  const x = pin?.anchor === first ? pin.x : null;
  const zoom = zoomState?.anchor === first ? zoomState.window : null;
  const pointsRef = useRef(hr.points);
  useEffect(() => {
    pointsRef.current = hr.points;
  }, [hr.points]);
  const onZoom = useCallback((w: TimeWindow, anchor: number) => {
    // A range with no reading in it has nothing to show in detail: stay where we are.
    if (!pointsRef.current.some((p) => p.t >= w.start && p.t <= w.end && p.bpm !== null)) return;
    setPin(null);
    setZoomState({ anchor, window: w });
  }, []);
  const onReset = useCallback(() => {
    setPin(null);
    setZoomState(null);
  }, []);
  const onScrub = useCallback((px: number | null, anchor: number) => setPin(px === null ? null : { anchor, x: px }), []);
  const onTap = useCallback(
    (px: number, anchor: number) => setPin((prev) => (prev?.anchor === anchor && Math.abs(prev.x - px) < 14 ? null : { anchor, x: px })),
    [],
  );
  const view = zoom ?? { start: first, end: last };
  const visible = hr.points.map((p, i) => ({ p, i })).filter(({ p }) => p.t >= view.start && p.t <= view.end);
  const domain = paddedDomain(visible.map(({ p }) => p.bpm));
  const bpms = visible.map(({ p }) => p.bpm).filter((b): b is number => b !== null);
  const zoneOf = (bpm: number) => hr.zones?.find((z) => bpm >= z.min && bpm <= z.max)?.label;
  // A zoomed window can lose its readings to a reload; never summarise an empty window as Infinity.
  const summary = bpms.length
    ? i18n.t("ui:hrChart.daySummary", { start: clock(view.start, tz), end: clock(view.end, tz), low: Math.min(...bpms), high: Math.max(...bpms) })
    : i18n.t("ui:hrChart.emptyDay");
  // The day chart draws heart rate grey and colours it by zone only inside workouts (WHOOP's day view), unless `zoned`;
  // an activity is all workout.
  const workouts = (hr.spans ?? []).filter((s) => s.kind === "workout");
  const inWorkout = (t: number) => variant === "activity" || zoned || workouts.some((s) => t >= s.start && t <= s.end);
  const rows = visible.map(({ p, i }) => {
    const on = inWorkout(p.t);
    // A minute at the edge of a workout belongs to both series, so the two strokes meet.
    const edge = i > 0 && inWorkout(hr.points[i - 1].t) !== on;
    return { t: p.t, bpm: p.bpm, hot: on || edge ? p.bpm : null, cool: !on || edge ? p.bpm : null };
  });
  const hot = rows.flatMap((r) => (r.hot == null ? [] : [r.hot]));
  const hotTop = hot.length ? Math.max(...hot) : 0;
  const hotBottom = hot.length ? Math.min(...hot) : 0;
  const bands = zoneBands(hr.zones ?? []);
  // An activity marks its start and end with dashed lines and bold times under them.
  const workout = variant === "activity" ? workouts[0] : undefined;
  const height = variant === "day" ? 200 : 180;

  return (
    <View>
      <ChartFigure summary={summary} height={height}>
        {({ width, height: h }) => {
          const margin = { top: 36, right: workout ? 8 : 28 };
          const x0 = 32;
          const x1 = width - margin.right;
          const y0 = margin.top;
          const y1 = h - AXIS_H;
          const tx = linearScale([view.start, view.end], [x0, x1]);
          const y = linearScale(domain, [y1, y0]);
          const yTicks = ticksIn(domain[0], domain[1], 4);
          // Zoomed in, ticks step finer with the window; unzoomed, the day keeps its 6-hourly ticks and an
          // activity its start and end.
          const tickTimes = zoom
            ? clockTicks(view.start, view.end, zoomTickMinutes(view.end - view.start), tz)
            : workout
              ? [workout.start, workout.end]
              : variant === "day"
                ? hourTicks(first, last, 6, tz)
                : clockTicks(first, last, last - first <= 3_600_000 ? 15 : last - first <= 3 * 3_600_000 ? 30 : 60, tz);
          // A workout's two ends always show (interval 0); else the web's interval="preserveStartEnd" minTickGap={24}.
          const shownTicks = workout && !zoom ? tickTimes.map((t) => ({ t, x: tx(t) })) : preserveStartEnd(tickTimes.map((t) => ({ x: tx(t), size: tickTextWidth(clockTick(t, tz)) })), 0, width, 24).map((k) => ({ t: tickTimes[k.index], x: k.x }));
          const inView = (t: number) => t >= view.start && t <= view.end;
          const sel = selection ? { lo: Math.min(Math.max(Math.min(selection.a, selection.b), x0), x1), hi: Math.min(Math.max(Math.max(selection.a, selection.b), x0), x1) } : null;
          // The pill names the window releasing would zoom to (snapped/widened), or nothing when it would not zoom.
          const selWindow = selection
            ? selectedWindow(view, { x0, x1 }, selection, { start: first, end: last }, variant === "activity" ? 2 * 60_000 : undefined)
            : null;
          const mk = (key: "hot" | "cool") => rows.map((r) => ({ x: tx(r.t), y: r[key] === null ? null : y(r[key]!) }));
          const strips = variant === "day" ? zoneStrips(hr.zones, domain, y, x1) : [];
          const valid = rows.filter((r) => r.bpm !== null);
          const vx = valid.map((r) => tx(r.t));
          const ai = x === null ? -1 : nearestIndex(vx, x);
          const a = ai >= 0 ? valid[ai] : null;
          const hotPaint = bandPaint(hotTop, hotBottom, bands, y, css);

          return (
            <>
              <PlotCanvas width={width} height={h}>
                <GridLines ys={yTicks.map(y)} x0={x0} x1={x1} />
                {variant === "day" && <SpanFills spans={hr.spans} x={tx} x0={x0} x1={x1} y0={y0} y1={y1} />}
                {variant === "day" && <ZoneStripBars strips={strips} css={css} />}
                {workout &&
                  [workout.start, workout.end].filter(inView).map((t) => (
                    <Group key={t}>
                      <DashedLine x1={tx(t)} x2={tx(t)} y1={y0} y2={y1} color={c["foreground-secondary"]} />
                      <Circle cx={tx(t)} cy={y1} r={2.5} color={c.foreground} />
                    </Group>
                  ))}
                {hr.now != null && inView(hr.now) && <DashedLine x1={tx(hr.now)} x2={tx(hr.now)} y1={y0} y2={y1} color={c["chart-cursor"]} dash={[4, 4]} />}
                {a && <DashedLine x1={tx(a.t)} x2={tx(a.t)} y1={y0} y2={y1} color={c["chart-cursor"]} />}
                <FadeFill path={areaPath(mk("cool"), y1, "monotone")} color={c.foreground} y0={y0} y1={y1} from={0.1} to={0} />
                <StrokePath path={linePath(mk("cool"), "monotone")} width={1.25} paint={{ color: c["muted-foreground"] }} />
                {hotTop > domain[0] && <FadeFill path={areaPath(mk("hot"), y1, "monotone")} color={css(bandColor(hotTop, bands))} y0={y(hotTop)} y1={y1} from={0.3} to={0} />}
                <StrokePath path={linePath(mk("hot"), "monotone")} width={1.75} paint={hotPaint} />
                {a && a.bpm !== null && <GlowDot x={tx(a.t)} y={y(a.bpm)} fill={css(bandColor(a.bpm, bands))} />}
              </PlotCanvas>
              {variant === "day" && <SpanHeads spans={hr.spans} x={tx} x0={x0} x1={x1} y0={y0} />}
              {variant === "day" && <ZoneStripLabels strips={strips} css={css} />}
              {yTicks.map((t) => (
                <ChartLabel key={t} x={yTickX(x0)} y={y(t)} anchor="end" w={x0}>{String(t)}</ChartLabel>
              ))}
              {shownTicks.map(({ t, x }) => (
                <ChartLabel key={t} x={x} y={xTickY(y1)} className={workout && !zoom ? "text-xs font-bold text-foreground" : undefined}>{clockTick(t, tz)}</ChartLabel>
              ))}
              {sel && sel.hi > sel.lo && (
                <View
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    left: sel.lo,
                    top: y0,
                    width: sel.hi - sel.lo,
                    height: y1 - y0,
                    backgroundColor: alpha(c["chart-cursor"], 0.3),
                    borderLeftWidth: 2,
                    borderRightWidth: 2,
                    borderColor: c["chart-cursor"],
                  }}
                />
              )}
              <ZoomLayer
                width={width}
                height={h}
                x0={x0}
                x1={x1}
                viewStart={view.start}
                viewEnd={view.end}
                boundsStart={first}
                boundsEnd={last}
                minSpanMs={variant === "activity" ? 2 * 60_000 : undefined}
                onZoom={onZoom}
                onSelection={setSelection}
                onScrub={onScrub}
                onTap={onTap}
                onReset={onReset}
              />
              {sel && sel.hi - sel.lo >= 24 && selWindow && (
                <View pointerEvents="none" style={{ position: "absolute", left: Math.min(Math.max((sel.lo + sel.hi) / 2 - 76, x0), Math.max(x0, x1 - 152)), top: 2, width: 152, alignItems: "center" }}>
                  <View className="rounded-full bg-secondary px-2.5 py-1">
                    <Text className="font-numeric text-xs font-bold leading-4 text-foreground">{`${clock(selWindow.start, tz)} – ${clock(selWindow.end, tz)}`}</Text>
                  </View>
                </View>
              )}
              <ScrubTick index={ai} />
              {a && a.bpm !== null && (
                <TooltipCard x={tx(a.t)} marks={[y(a.bpm)]} width={width} height={h} title={clock(a.t, tz)}>
                  <TooltipLine color={css(bandColor(a.bpm, bands))}>{`${a.bpm} bpm`}</TooltipLine>
                  {!!zoneOf(a.bpm) && <ZoneName name={zoneOf(a.bpm)!} />}
                </TooltipCard>
              )}
            </>
          );
        }}
      </ChartFigure>
      {zoom && !selection && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={i18n.t("ui:hrChart.resetZoom")}
          onPress={onReset}
          hitSlop={8}
          style={{ position: "absolute", left: 36, top: 2 }}
          className="rounded-full bg-secondary px-2.5 py-1"
        >
          <Text className="font-numeric text-xs font-bold leading-4 text-foreground">{`${clock(zoom.start, tz)} – ${clock(zoom.end, tz)}  ×`}</Text>
        </Pressable>
      )}
    </View>
  );
}

/**
 * The chart's touch layer: drag horizontally to select a time range and zoom into it on release (a vertical
 * drag still scrolls the page), hold then drag to scrub the reading under the finger (as ExplorerChart does),
 * tap to pin a reading (tap it again to clear), double-tap to reset the zoom.
 * The selection maths runs on the JS thread in `finish`, so the gesture itself only reports pixels.
 */
function ZoomLayer({
  width,
  height,
  x0,
  x1,
  viewStart,
  viewEnd,
  boundsStart,
  boundsEnd,
  minSpanMs,
  onZoom,
  onSelection,
  onScrub,
  onTap,
  onReset,
}: {
  width: number;
  height: number;
  x0: number;
  x1: number;
  viewStart: number;
  viewEnd: number;
  boundsStart: number;
  boundsEnd: number;
  minSpanMs?: number;
  onZoom: (w: TimeWindow, anchor: number) => void;
  onSelection: (s: { a: number; b: number } | null) => void;
  onScrub: (x: number | null, anchor: number) => void;
  onTap: (x: number, anchor: number) => void;
  onReset: () => void;
}) {
  const finish = useCallback(
    (a: number, b: number) => {
      onSelection(null);
      const w = selectedWindow({ start: viewStart, end: viewEnd }, { x0, x1 }, { a, b }, { start: boundsStart, end: boundsEnd }, minSpanMs);
      if (w) onZoom(w, boundsStart);
    },
    [x0, x1, viewStart, viewEnd, boundsStart, boundsEnd, minSpanMs, onZoom, onSelection],
  );
  const gesture = useMemo(
    () =>
      Gesture.Race(
        Gesture.Exclusive(
          Gesture.Tap()
            .numberOfTaps(2)
            .maxDuration(300)
            .onEnd((_e, ok) => {
              if (ok) runOnJS(onReset)();
            }),
          Gesture.Tap()
            .maxDuration(300)
            .onEnd((e, ok) => {
              if (ok) runOnJS(onTap)(e.x, boundsStart);
            }),
        ),
        Gesture.Pan()
          .activateAfterLongPress(220)
          .maxPointers(1)
          .onStart((e) => {
            runOnJS(onScrub)(e.x, boundsStart);
          })
          .onUpdate((e) => {
            runOnJS(onScrub)(e.x, boundsStart);
          })
          .onFinalize((_e, success) => {
            if (success) runOnJS(onScrub)(null, boundsStart);
          }),
        Gesture.Pan()
          .activeOffsetX([-8, 8])
          .failOffsetY([-14, 14])
          .maxPointers(1)
          .onStart((e) => {
            runOnJS(onSelection)({ a: e.x - e.translationX, b: e.x });
          })
          .onUpdate((e) => {
            runOnJS(onSelection)({ a: e.x - e.translationX, b: e.x });
          })
          .onEnd((e, ok) => {
            if (ok) runOnJS(finish)(e.x - e.translationX, e.x);
          })
          .onFinalize((_e, success) => {
            if (!success) runOnJS(onSelection)(null);
          }),
      ),
    [finish, onSelection, onScrub, onTap, onReset, boundsStart],
  );
  return (
    <GestureDetector gesture={gesture}>
      <View style={{ position: "absolute", left: 0, top: 0, width, height }} />
    </GestureDetector>
  );
}

function ZoneName({ name }: { name: string }) {
  return <Text className="text-xs font-medium leading-4 text-muted-foreground">{name}</Text>;
}

/** Heart rate across the day or an activity, with zones and markers (spec §5.7). */
export function IntradayHrChart({ data, variant = "day", zoned = false }: IntradayHrChartProps) {
  const empty = (
    <View className="items-center">
      <EmptyState body={i18n.t("ui:hrChart.emptyDay")} />
    </View>
  );
  return (
    <MetricState
      metric={data}
      skeleton={<IntradayHrChartSkeleton variant={variant} />}
      empty={empty}
      renderReason={(r) => (
        <View className="items-center">
          <ReasonPlaceholder reason={r} size="md" />
        </View>
      )}
    >
      {(hr) => (hr.points.some((p) => p.bpm !== null) ? <Chart hr={hr} variant={variant} zoned={zoned} /> : empty)}
    </MetricState>
  );
}

export function IntradayHrChartSkeleton({ variant = "day" }: { variant?: "day" | "activity" }) {
  return <Skeleton className={`${variant === "day" ? "h-[200px]" : "h-[180px]"} rounded-lg bg-skeleton`} />;
}
IntradayHrChart.Skeleton = IntradayHrChartSkeleton;
