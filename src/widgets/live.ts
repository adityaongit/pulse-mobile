// Live heart rate on the widget (#158): while a Bluetooth heart-rate link is live, the widget's Heart rate shows the
// strap's bpm, pushed at most once a minute. Android otherwise redraws widgets on its own schedule (30 minutes at the
// shortest), and pushing more often costs battery. Once the link ends, the next refresh shows the latest Health
// Connect reading again. Nothing is pushed without a widget on the home screen (refreshWidgets checks).
import { liveBle } from "@/health/ble";
import { appState, queryCtx } from "@/state/app";
import { keepWindow } from "./model";
import { refreshWidgets } from "./publish";

const EVERY_S = 60;

/** Starts feeding the widget from the strap; returns the stop. */
export function startLiveWidget(): () => void {
  let window: { ts: number; bpm: number }[] = [];
  let pushed = 0;
  return liveBle.onSample((s) => {
    if (s.contact === false) return;
    window = keepWindow(window, s);
    const latest = window[window.length - 1]!;
    if (latest.ts - pushed < EVERY_S) return;
    const { store, profile, source, onboarded } = appState();
    if (!store || !profile || !source || !onboarded) return;
    pushed = latest.ts;
    void refreshWidgets(queryCtx(), source, { reading: { latest, samples: window } });
  });
}
