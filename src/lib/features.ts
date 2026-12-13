/**
 * UI that matches the reference app but has no data source in Pulse yet. Each component is built and kept off
 * until its backend exists; turning a flag on is the only change needed to show it.
 */
export const FEATURES = {
  /** Record a workout live (type picker, map, live heart rate). Pulse imports workouts from Fitbit instead. */
  startActivity: false,
  /** Add a past workout by hand (type picker, start and end). Pulse can't write a workout to Google Health. */
  logActivity: false,
  /** Log a strength session exercise by exercise (src/screens/strength, docs/algorithms/muscular-load.md). */
  strengthTrainer: true,
  /** Share a live workout card. */
  liveShare: false,
  /** A multi-day coaching plan with progress. */
  myPlan: false,
  /** A smart alarm set from Pulse. Fitbit's alarms are not readable through Google Health. */
  sleepAlarm: false,
  /** Share of the night in high, medium and low stress. Pulse's stress model leaves sleep minutes out. */
  sleepStress: false,
  /** Health's Blood Pressure Insights (Beta), an estimate from wearable signals. Pulse shows cuff readings from Health
   * Connect (Health Monitor) but estimates nothing. */
  bloodPressure: false,
  /** A strength session's muscular load beside its heart-rate strain, from the sets logged (strain itself stays heart-rate based). */
  muscularLoad: true,
} as const
