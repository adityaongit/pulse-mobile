import { describe, expect, it } from "vitest";
import { MIN_ZOOM_SPAN_MS, selectedWindow, zoomTickMinutes } from "./hrZoom";

const HOUR = 3_600_000;
const MINUTE = 60_000;
// A day on a 300 px plot: x 32..332 shows 00:00..24:00.
const day = { start: 0, end: 24 * HOUR };
const plot = { x0: 32, x1: 332 };

describe("selectedWindow", () => {
  it("maps a drag to the time range under it, snapped to whole minutes", () => {
    // 107 px is 06:00, 182 px is 12:00.
    expect(selectedWindow(day, plot, { a: 107, b: 182 }, day)).toEqual({ start: 6 * HOUR, end: 12 * HOUR });
    // A right-to-left drag selects the same range.
    expect(selectedWindow(day, plot, { a: 182, b: 107 }, day)).toEqual({ start: 6 * HOUR, end: 12 * HOUR });
  });

  it("ignores a drag too short to be a selection", () => {
    expect(selectedWindow(day, plot, { a: 100, b: 110 }, day)).toBeNull();
  });

  it("clamps a drag that runs past the plot edges", () => {
    expect(selectedWindow(day, plot, { a: -50, b: 107 }, day)).toEqual({ start: 0, end: 6 * HOUR });
  });

  it("zooms further from an already zoomed view", () => {
    const view = { start: 6 * HOUR, end: 12 * HOUR };
    expect(selectedWindow(view, plot, { a: 107, b: 182 }, day)).toEqual({ start: 7.5 * HOUR, end: 9 * HOUR });
  });

  it("widens a very narrow selection to the minimum span", () => {
    const view = { start: 6 * HOUR, end: 6 * HOUR + 30 * MINUTE };
    const w = selectedWindow(view, plot, { a: 170, b: 196 }, day);
    expect(w).not.toBeNull();
    expect(w!.end - w!.start).toBe(MIN_ZOOM_SPAN_MS);
  });

  it("does not zoom when the selection is the whole view", () => {
    expect(selectedWindow(day, plot, { a: 32, b: 332 }, day)).toBeNull();
  });

  it("does not zoom when the selection is most of the view", () => {
    // 90% of the day: a chip over an unchanged chart would only confuse.
    expect(selectedWindow(day, plot, { a: 47, b: 317 }, day)).toBeNull();
    // 80% still zooms.
    expect(selectedWindow(day, plot, { a: 62, b: 302 }, day)).not.toBeNull();
  });

  it("returns null for non-finite input and for bounds narrower than the minimum span", () => {
    expect(selectedWindow(day, plot, { a: Number.NaN, b: 182 }, day)).toBeNull();
    const tiny = { start: 0, end: 4 * MINUTE };
    expect(selectedWindow(tiny, plot, { a: 40, b: 320 }, tiny)).toBeNull();
  });

  it("honours a narrower minimum span for activities", () => {
    const view = { start: 6 * HOUR, end: 6 * HOUR + 30 * MINUTE };
    const w = selectedWindow(view, plot, { a: 170, b: 196 }, day, 2 * MINUTE);
    expect(w).not.toBeNull();
    expect(w!.end - w!.start).toBeGreaterThanOrEqual(2 * MINUTE);
    expect(w!.end - w!.start).toBeLessThan(MIN_ZOOM_SPAN_MS);
  });
});

describe("zoomTickMinutes", () => {
  it("steps finer as the window narrows", () => {
    expect(zoomTickMinutes(5 * MINUTE)).toBe(1);
    expect(zoomTickMinutes(10 * MINUTE)).toBe(2);
    expect(zoomTickMinutes(30 * MINUTE)).toBe(5);
    expect(zoomTickMinutes(HOUR)).toBe(15);
    expect(zoomTickMinutes(2 * HOUR)).toBe(30);
    expect(zoomTickMinutes(6 * HOUR)).toBe(60);
    expect(zoomTickMinutes(12 * HOUR)).toBe(120);
  });
});
