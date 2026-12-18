# Tier 1 features: small additions on data Pulse already has

Date: 2026-12-05. Status: plan, nothing built.

These five features came out of a comparison with another open-source, on-device health app. Only the ideas are taken. Its code is AGPL-3.0, so none of it is copied here.

All five keep the current UI. None adds a tab or a screen. Each one reuses data Pulse already stores and adds at most one settings toggle and some copy.

| # | Feature | Size | Touches the engine? |
|---|---|---|---|
| U1 | Tagged days kept out of baselines | M | yes: bumps `SCORING_VERSION` |
| U2 | Caffeine cutoff reminder | S | no |
| U3 | Air charge reminder, folded into the wind-down reminder | S | no |
| U4 | Faster food logging: recent foods and "Same as yesterday" | S–M | no |
| U5 | Smoothed weight trend | S | no |

Build order: U1 first (highest value, and the only one that rescores history), then U2 and U3 together (same file, same scheduler), then U4, then U5.

Before every commit, run `pnpm typecheck && pnpm lint && pnpm test` (AGENTS.md).

---

## U1. Tagged days kept out of baselines

**Problem.** One week of illness, travel or drinking pulls the 60-day HRV, resting-HR, breathing and temperature baselines. Recovery then judges the following weeks against a "normal" that isn't normal.

**Idea.** A night that follows a day tagged `illness`, `alcohol`, `travel` or `air_travel` in the Journal still gets its own scores, judged against earlier baselines as today. It is simply not folded into the baselines that later days use.

The journal already has these tags (`DEFAULT_JOURNAL_TAGS` in `src/queries/journal.ts`, `src/lib/behaviors.ts`), so there is no new logging UI.

```mermaid
flowchart LR
  J[Journal: day D tagged<br>illness / alcohol / travel] --> X{Setting on?}
  X -->|no| F[fold night D+1 into baselines<br>as today]
  X -->|yes| S[score night D+1 against<br>earlier baselines]
  S --> N[push null for D+1 into<br>e.aggs and rhrAggs]
  N --> L[days after D+1 see a gap,<br>not the sick night]
```

**Which night.** A tag on day D excludes the night scored on day D+1. This is the same pairing journal impact uses (`src/core/algorithms/journalImpact.ts`: behaviour on D, outcome on the next day).

**Changes.** Read halo (`~/personal/halo`) beside every pipeline edit (AGENTS.md). If halo has no such exclusion, the Pulse-only part goes in its own helper, so the copies stay comparable.
- `src/pipeline/engine.ts` `foldEngineDay`: when the day is excluded, push an all-null `DayAggRow` into `e.aggs`. The 60-day window keeps its length, so the excluded day is a gap. `baseline()` already skips nulls, so `src/core/engine/baselines.ts` needs no change.
- `src/pipeline/stage1.ts` `rhrBaseFor`: leave excluded days out of `rhrAggs`. That baseline feeds workout TRIMP and EPOC, and it is part of `stage1Key`, so excluded days must also be part of the key.
- `src/pipeline/stage2.ts`: pass the set of excluded days (built from the `journal` map it already reads) into the fold.
- Check `src/pipeline/restingHr.ts` and halo's EWMA baselines (`src/core/scoring/baselines.ts`, used by the Health Monitor). Apply the same exclusion there, or write down here why not.
- Invalidation. A tag edit on day D must rescore D+1 and every later day in the 60-day window, not only D. Check what `src/actions/journal.ts` marks dirty and how `stage2`'s `resume` picks its start day, and widen the dirty range if needed.
- Bump `SCORING_VERSION` (34 to 35) in `src/pipeline/types.ts`.

**UI.**
- One toggle in Settings › Data: "Keep tagged days out of my baselines", on by default.
- One line on the Recovery info sheet when it applies: "3 tagged nights in the last 60 days are left out of your baseline."
- Copy goes through i18n keys (English first; other languages fall back).

**Tests.**
- An engine test: an `illness` tag on D leaves day D+2's HRV baseline equal to the run without night D+1; with the toggle off, the baseline includes it.
- A `stage1Key` test: tagging a day changes the key of the days whose RHR baseline it fed.

**Done when** a tagged night no longer moves later baselines, the toggle restores the old behaviour, and a tag edit rescores the right days.

---

## U2. Caffeine cutoff reminder

**Problem.** Caffeine late in the day hurts sleep. Pulse knows tonight's planned bedtime, and the journal shows who drinks caffeine, but nothing warns before the cutoff.

**Idea.** A reminder fires at `bedtime − 8 h`: "Last call for caffeine if you want to be asleep by 23:00." Eight hours is roughly 1.5 half-lives, and caffeine 6 hours before bed still measurably cuts sleep.

**Who gets it.** It is off by default and turned on in Settings › Notifications. While it is on, it fires only on days when caffeine (`caffeine` or `late_caffeine`) was logged on at least 3 of the last 14 days, so people who don't drink caffeine never see it.

**Changes.**
- `src/background/smart.ts`: a pure `planCaffeine(input)` beside `planBedtime`. It takes the same planner `plans` input, so it reads the same bedtime. It returns `schedule`, `keep` or `cancel` in the same shape.
  - Mark the 8 h with `// ponytail: fixed 8 h before bedtime; make it a setting if anyone asks`.
- `src/background/notify.ts`: `CAFFEINE_ID = "pulse.caffeine"`. Factor the bedtime scheduler into one `scheduleAt(id, payload, at)` that both reminders use.
- Re-plan after every sync run, where the bedtime reminder is re-planned now.
- Add the settings key (`src/background/settings.ts`), the i18n copy (`notifications` namespace) and a telemetry code for a failed schedule (`docs/telemetry.md`).

**Tests.** `planCaffeine` unit tests:
- schedules when the habit qualifies;
- cancels when the setting is off, the habit doesn't qualify, or the cutoff has already passed;
- keeps a reminder that has already fired today.

---

## U3. Air charge reminder, folded into the wind-down reminder

**Problem.** The Air dies overnight and the night is lost. Pulse already reads the Air's battery (`src/health/airBattery.ts`, at most hourly from the background task).

**Idea.** No new notification. When the battery is low, the existing wind-down reminder's body gets one more sentence: "Charge your Air first: 18% left." Wind-down is when people can charge without losing sleep data.

**Rule.** Add the sentence when the latest reading is under 12 hours old, the band is not charging, and the level is 25% or less.
- Mark it with `// ponytail: fixed 25% threshold; estimate overnight drain from a short reading history if it misfires`.

**Changes.**
- `planBedtime` in `src/background/smart.ts` takes `battery: { percent, charging, readAt } | null`. The caller passes the saved reading.
- The body copy comes in two forms (with and without the battery sentence) as i18n keys.

**Limits, stated in the copy and in Settings.**
- No reminder when the wind-down reminder is off.
- No reminder on phones that can't read the battery (not arm64, or Nearby devices not granted).
- The reading can be up to an hour old when the reminder is planned.

**Tests.** `planBedtime` with a low battery, a charging band, a stale reading and no reading.

---

## U4. Faster food logging: recent foods and "Same as yesterday"

**Problem.** Most meals repeat. Today every entry goes through a photo, a description or typing, which costs time and, for the AI routes, an API call.

**Idea.** Add two shortcuts at the top of the food sheet (`src/screens/nutrition/FoodPage.tsx`), above the three existing ways:
- **Same as yesterday.** Shown when yesterday has entries for the chosen meal. One tap fills the editable list with them.
- **Recent.** Up to 8 chips: distinct foods (by lowercased name) from the last 14 days, the chosen meal's most frequent first. A tap adds that food to the list.

Both fill the same editable list that AI estimates use. The person can check the list before saving, and saving goes through `logFoods` unchanged with `via: "manual"`. So validation, the Fitbit double-count rule (`src/queries/food.ts`) and storage don't change.

**Changes.**
- `src/queries/food.ts`: a pure `recentFoods(entries, day, meal)` plus a small loader that uses `store.loggedEntries(fromTs)` and keeps `nutrition-log` rows from both sources.
- `FoodPage.tsx`: the two shortcuts, built from the existing `Chips` and `TaskSection`.
- i18n copy.

**Not now:** saved meals (named groups of foods) and barcode scanning. Barcode scanning needs a network lookup, which is a privacy decision of its own. Add saved meals if recents and "Same as yesterday" turn out not to be enough.

**Tests.** `recentFoods`: dedupes by name, ranks by frequency for the meal, caps at 8, ignores entries older than 14 days, and returns nothing for a day with no history.

---

## U5. Smoothed weight trend

**Problem.** Day-to-day weight swings by 1–2 kg from water and food. The weight chart shows that noise as if it were change.

**Idea.** Draw a smoothed trend line over the daily weights, as in *The Hacker's Diet*: an exponential moving average with α = 0.1 over the days that have a weigh-in, skipping days without one. Where the screen shows today's weight, also show the trend value.

**Changes.**
- `src/lib/trend.ts`: a pure `ewma(values, alpha)` that skips nulls.
- `src/queries/trends.ts`: an optional `smooth: true` on the `weight` metric definition. The view model gains `smoothed: (number | null)[]`.
- The trend chart draws a second line when `smoothed` is present, using the existing tokens (no hex colours). Check first whether the chart kit in `src/ui/charts` already supports an overlay line.

**Tests.** `ewma`: a constant series stays constant, nulls are skipped, and one spike moves the trend by α of the jump.

---

## Open questions

1. U1: should `illness` also exclude the tagged day's own night (D), not only D+1? Illness starts before you tag it. The plan uses D+1 for consistency with journal impact.
2. U1: do the halo EWMA baselines (Health Monitor) get the same exclusion? This plan assumes yes, pending a read of `src/core/scoring/baselines.ts` and its callers.
3. U2: off by default, or on for anyone whose caffeine habit qualifies? This plan says off.
4. U3: is 25% the right threshold for one night on the Air? Check against real readings once the battery history is long enough.
