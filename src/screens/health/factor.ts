// The heading of each Healthspan factor (spec §11 R43), worked out on screen from the years halo's query gives: where the factor stands for long-term health, from the years it
// adds to or takes off Pulse Age. See docs/algorithms/healthspan.md, "Factor copy".

import { i18n } from "@/i18n/config";

/** Years either side of zero that count as "on track" (*tunable*). */
export const ON_TRACK_YEARS = 0.3;

export type FactorState = "outperforming" | "on_track" | "underperforming";

export function factorState(years: number): FactorState {
  if (years <= -ON_TRACK_YEARS) return "outperforming";
  if (years >= ON_TRACK_YEARS) return "underperforming";
  return "on_track";
}

/** The heading for a factor: where it stands for long-term health. */
export function factorTitle(years: number): string {
  const state = factorState(years);
  return i18n.t(state === "outperforming" ? "health:factor.outperforming" : state === "underperforming" ? "health:factor.roomToImprove" : "health:factor.onTrack");
}
