import { describe, expect, it } from "vitest";
import { alertBand, alertOf, NO_ALERT, parseAlert, type AlertChoice } from "./hrAlert";

describe("heart-rate alert band (#108)", () => {
  it("runs from the zone's lower bound to just under the next zone, Zone 5 to max HR", () => {
    // 190 max: zones from 95, 114, 133, 152, 171.
    expect(alertBand(2, 190)).toEqual({ low: 114, high: 132 });
    expect(alertBand(5, 190)).toEqual({ low: 171, high: 190 });
    expect(alertBand(1, 190, [100, 120, 140, 160, 175])).toEqual({ low: 100, high: 119 });
  });
});

describe("the alert to start with (#166)", () => {
  const custom = (low: string, high: string): AlertChoice => ({ on: "custom", low, high, cue: "sound" });
  it("is a zone's range or the typed limits, with the cue", () => {
    expect(alertOf(NO_ALERT, 190)).toBeNull();
    expect(alertOf({ ...NO_ALERT, on: 2, cue: "both" }, 190)).toEqual({ low: 114, high: 132, cue: "both" });
    expect(alertOf(custom("120", "145"), 190)).toEqual({ low: 120, high: 145, cue: "sound" });
  });
  it("takes one limit alone: the other side never alerts", () => {
    expect(alertOf(custom("", "150"), 190)).toEqual({ low: 30, high: 150, cue: "sound" });
    expect(alertOf(custom("110", " "), 190)).toEqual({ low: 110, high: 240, cue: "sound" });
  });
  it("refuses limits that make no range", () => {
    for (const [low, high] of [["", ""], ["150", "120"], ["130", "130"], ["10", "150"], ["100", "300"], ["12.5", "150"]]) expect(alertOf(custom(low, high), 190), `${low}-${high}`).toBe("invalid");
  });
});

describe("the remembered choice", () => {
  it("round-trips, reads 1.1's bare zone, and falls back to off", () => {
    const a: AlertChoice = { on: "custom", low: "120", high: "", cue: "both" };
    expect(parseAlert(JSON.stringify(a))).toEqual(a);
    expect(parseAlert("2")).toEqual({ ...NO_ALERT, on: 2 });
    for (const bad of [null, "", "9", "{", "[]", '{"on":"x","low":5,"cue":"loud"}']) expect(parseAlert(bad)).toEqual(NO_ALERT);
  });
});
