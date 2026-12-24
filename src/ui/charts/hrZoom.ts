// Drag-to-zoom maths for the intraday heart-rate chart: a horizontal drag across the plot selects a time
// range, and releasing zooms the chart into it. Pure numbers, so it is testable in Node like geometry.ts.

/** A stretch of time on the chart's x axis, epoch ms. */
export type TimeWindow = { start: number; end: number };

/** A drag shorter than this is a tap or a wobble, not a selection. */
export const MIN_SELECT_PX = 24;
/** The narrowest window a selection can zoom to: five minute-mean points. */
export const MIN_ZOOM_SPAN_MS = 5 * 60_000;

const MINUTE = 60_000;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/**
 * The window a drag from pixel `a` to pixel `b` selects, or null when the drag is too short or selects
 * (almost) everything already on screen. The drag is read against the plot's pixel extent [x0, x1] showing
 * `view`, snapped outward to whole minutes (the series is minute means), kept inside `bounds`, and widened
 * to `minSpanMs` around its centre when it lands narrower (activities pass a narrower floor than the day).
 */
export function selectedWindow(
  view: TimeWindow,
  plot: { x0: number; x1: number },
  drag: { a: number; b: number },
  bounds: TimeWindow,
  minSpanMs: number = MIN_ZOOM_SPAN_MS,
): TimeWindow | null {
  if (![drag.a, drag.b, plot.x0, plot.x1, view.start, view.end, bounds.start, bounds.end, minSpanMs].every(Number.isFinite)) return null;
  if (Math.abs(drag.b - drag.a) < MIN_SELECT_PX || plot.x1 <= plot.x0 || view.end <= view.start) return null;
  const at = (px: number) => view.start + ((clamp(px, plot.x0, plot.x1) - plot.x0) / (plot.x1 - plot.x0)) * (view.end - view.start);
  let start = Math.floor(Math.min(at(drag.a), at(drag.b)) / MINUTE) * MINUTE;
  let end = Math.ceil(Math.max(at(drag.a), at(drag.b)) / MINUTE) * MINUTE;
  start = clamp(start, bounds.start, bounds.end);
  end = clamp(end, bounds.start, bounds.end);
  if (end - start < minSpanMs) {
    const mid = (start + end) / 2;
    start = clamp(mid - minSpanMs / 2, bounds.start, Math.max(bounds.start, bounds.end - minSpanMs));
    end = Math.min(bounds.end, start + minSpanMs);
  }
  // Selecting most of the view again is not a zoom worth a chip: only a clearly tighter window counts.
  if (end - start >= (view.end - view.start) * 0.85) return null;
  return { start, end };
}

/** X-axis tick step, in minutes, for a zoomed window: finer as the window narrows. */
export function zoomTickMinutes(spanMs: number): number {
  if (spanMs <= 6 * MINUTE) return 1;
  if (spanMs <= 15 * MINUTE) return 2;
  if (spanMs <= 30 * MINUTE) return 5;
  if (spanMs <= 90 * MINUTE) return 15;
  if (spanMs <= 3 * 60 * MINUTE) return 30;
  if (spanMs <= 8 * 60 * MINUTE) return 60;
  return 120;
}
