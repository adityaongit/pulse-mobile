# UI and UX audit (2026-11-29)

This audit is a read-only pass over every screen's code and the English copy (`src/i18n/locales/en`). Its goal is to make Pulse feel more professional: less text on screen, nothing shown that has no data, and one name for each feature. Line numbers are from the date of the audit. Check each finding against the code before fixing it.

The cross-cutting rules at the end belong in `docs/design/spec.md` §6.

## Top 10

1. **The About paragraphs at the foot of the metric pages.**
   - Where: `MetricScreen.tsx:127-133` (`trends:metricAbout.*`, `vm.source`) and `TrendViewScreen.tsx:116-122` (`trends:aboutBody.*`).
   - Fix: cut both About cards and put the text behind the header (i).
   - `metrics:derivedNote` (40 words) still mentions Google sign-in, which Pulse no longer has. New copy: "Pulse works this out from your heart rate and steps."
   - `trends:metricSource.monitor` ("± 1 SD"). New copy: "Shaded: your usual range."
2. **Statistics jargon on screen.**
   - `health:vitals.note` ("average ± 1 SD", `VitalTiles.tsx:60,78`): cut it. The chip already says it.
   - `ui:contributor.baseline` ("Baseline 52 ± 6 ms"): "Usual 46 - 58 ms".
   - "Impact (SD)" and "90% CI" (`DriverList.tsx:61,123`, `app/journal/impact.tsx:33-59`): show "Impact" in % or ms, and "Clear effect" or "Unclear".
   - The ACWR "1.12" and "Fatigue ÷ Fitness" figures: lead with the status word and keep the number in the info dialog.
   - "RMSSD" becomes "HRV". "SWS (Deep)" becomes "Deep".
3. **Footnotes under charts and cards. Move them into the card's (i).**
   - `strain:zoneNote` and `workouts:zoneNote`: these sit under every zones block.
   - `health:monitor.legend`
   - `reasons:tag.provisionalExplain` (Energy)
   - `health:healthspan.pace*`
   - `health:fitness.ffsCaption`
   - `strain:activity.hrrNote`
   - `strain:cost.footer` and `strain:cost.costSentence`
   - `strain:detected.note` (34 words)
   - `trends:stepReference` (cites a study)
   - `nutrition:balance.note`, `nutrition:history.note` and `nutrition:basis.*`
   - `goals:planHint.*` (cites the WHO and a paper)
   - `ui:breath.*Edu` (cites Stanford)
4. **Stacks of "--", "No data" and reason lines.**
   - Screens affected:
     - Stress: four messages on an empty day, and it says "today" on past days.
     - Healthspan without Pulse Age: the orb, the intro, the stats, the history and 3 contributor cards are all empty.
     - Monitor: shows "--/5", and Weight and Body fat always draw "--".
     - The Health hub's BP tile.
     - Heart rate.
     - Activity: Training effect and HR recovery.
     - Strain: Readiness and Status for a new user.
     - Home: the heart rate tile, Monitor and Stress.
   - Fix: one reason line at the hero, and hide every card that depends on it.
5. **Behaviour insights is a wall of text, and has 5 names.**
   - `app/journal/insights.tsx:52-66` stacks a heading, a 20-word intro, "Updated daily", a 26-word unlock line and a 21-word footer.
   - Fix:
     - Intro: "How each behaviour moves your next day."
     - Unlock: "Needs 5 days with and 5 without."
     - Put the footer behind an (i).
   - Call it "Behaviour insights" everywhere. `recovery:behaviors.title` uses the US spelling.
6. **Sleep and Strain repeat themselves.**
   - Sleep: the summary rows repeat the three cards below them, "Hours of sleep" appears 3 times, and Weekly Trends has 7 charts.
     - Drop the summary card.
     - Show 3 trend charts and a "See all trends" link.
   - Strain: about 12 blocks.
     - Hide the Training cards until they have values.
     - Move Goals and Weekly plan to the Goals page.
7. **Developer, debug and legal text shown to users.**
   - Developer and debug surfaces:
     - The background-sync "Last runs" log (`NotificationsSection.tsx:62-78`).
     - Data check → Run.
     - "Scoring is ported from noop." and the scoring-version row (`About.tsx:21-27`).
     - Garmin, Firstbeat and EPOC in info dialogs.
     - Raw error strings (`Connect.tsx:57`, `DataSource.tsx:243`).
   - Fix: gate the diagnostics to dev builds or Report a problem.
   - Disclaimers: the Health tab has 4. Keep one in About and onboarding, plus one line on the ECG page.
8. **"Add activity" is a dead end next to Pulse's own "Start activity".**
   - It only says to use the Fitbit app (`ui:infoCards.addActivity*`, `PlusMenu.tsx:55-57`).
   - Fix: remove it. Empty state: "No activities yet today."
   - Also, the round button silently turns into Coach once an AI key is saved (`CheckInAction.tsx:47-56`, where "Coach" is a literal). Give Coach its own entry point.
9. **One feature, several names.**
   - Check-in is also called "Journal", "Save journal" and "Dismiss journal?".
   - Live workout, Start activity and Finish workout are used for the same flow.
   - The vitals are named 3 ways across the hub, Monitor and Home.
   - The illness alert has 2 different titles.
   - Score names are not always capitalised: "sleep performance", "Avg recovery", "Strain target reached".
10. **Four overlapping "metric over time" screens.**
    - The screens: `/trends`, `/trend/[key]` ("Trend view"), `/metric/[key]` and `/chart`.
    - "Explore your recovery insights" opens a chart, not insights.
    - "Reports" (weekly) and "Report a problem" collide, and More has 3 Reports rows.
    - Fix:
      - Make `/metric/[key]` the single page per metric.
      - Make Trends a list of metrics.
      - Keep one Reports row.

## By screen

### Home
- **Med.** `home:alert.illnessBody` is 21 words. New copy: "Several vitals moved off your normal range together. Consider an easier day."
- **Med.** Insight cards have an `href` (`queries/home.ts:201-207`) but can't be tapped. Make the card open it.
- **Med.** Edit Home and My Dashboard show a full-screen "Success / Your preferences have been saved." Use a toast and go back.
- **Med.** "Customize" (My Dashboard) and "Edit Home" are two editors. Fold the dashboard editor into Edit Home, or rename it "Edit dashboard".
- **Med.** Tonight's sleep and Energy Bank render a full card just to show a reason. Hide them until they have a value.
- **Low.** Casing: "My journal" should be "My Journal".
- **Low.** "vs. 30-day avg" and "vs. 30-day average" both appear. `KeyStatRow.tsx:212` hard-codes the English "Your range" and "30-day avg".
- **Low.** `home:outlook.band.*` uses a lowercase "green".
- **Low.** The "From your phone" aside repeats each tile's chip.

### Health hub
- **Med.** Hard-coded English in `HealthScreen.tsx`: Healthspan, Pace of Aging, Stress Monitor, Health Monitor, BP, RHR and HRV.
- **Med.** Five "--" vitals appear above `hub.noReadingsLastNight`. Show the line only.
- **Med.** `hub.noHealthspan` is jargon. New copy: "Pulse Age appears after about 3 weeks of data."
- **Med.** The Nutrition card is just a 20-word sentence. Show today's kcal and protein instead.
- **Med.** HRV Status is a full card with no link, and Recovery repeats it. Make it a status row that links to Recovery.
- **Med.** Energy Bank's page is reachable only from Home. Add a card for it on the hub.
- **Low.** "1:20 hrs" should be "1:20".
- **Low.** The Pace of Aging scale labels are wrong.
- **Low.** `fitness.noVo2` should read "No VO2 max yet".

### Health Monitor, BP and ECG
- **Med.** `health:info.monitorBody` still mentions blood oxygen and "standard deviation".
- **Med.** The RHR range shows as "52.0 - 58.0". Use the vital's own format.
- **Med.** "Blood pressure" appears twice, as the section title and the card header.
- **Med.** "--/--", "No data" and a hint stack up. Show the latest reading with its date instead.
- **Med.** The AHA/ACC guideline table is inline. Move it behind an (i).
- **Low.**
  - "30-Day Category Breakdown" should be "Last 30 days".
  - Text at 10 and 11 px.
  - The IRN and page-empty copy.
  - The dead `rhythm.none` branch.

### Stress
- **Med.** "vs. typical Monday" appears three ways. Keep only the faded bar.
- **Low.**
  - Card titles "Today" and "Total day" become "Through the day" and "Time by level".
  - Shorten `more:breathe.cardBody`.
  - Plain-language `info.stressIntro`.

### Energy Bank
- **Med.** Units are mixed: %, +32 and "5 points". Use % throughout.
- **Low.** The `higher` title and body repeat each other.

### Healthspan
- **Med.** Hard-coded titles.
- **Med.** `insight.termsSome` should read "Based on 6 of 9 inputs."
- **Med.** `ContributorCard` has 5 text blocks per row. Keep the verdict and target and put one sentence behind the (i).
- **Med.** `hs.leanNeeds` should read "Needs body fat or height", and link to Profile.
- **Low.** Two different definitions of Pace of Aging.
- **Low.** The lean mass row has no icon.

### Fitness
- **Med.** "Training load" is hard-coded.
- **Med.** The `load.*Body` copy repeats the chip.
- **Med.** Drop "(FRIEND registry)".
- **Med.** Four empty states. Hide the VO2 trend and merge the load reasons into one.
- **Low.** A chart line is called "Fitness" on the Fitness screen.
- **Low.** The 1.4 vs 1.5 spike threshold doesn't match between the info and the bands.

### Heart rate and HRV Status
- **Low.** An a11y label built with an English "to".
- **Low.** `info.hrBody2` reads like a developer wrote it.
- **Med.** `strain:hrvLine.*` repeats the status. Show it only for Low.

### Sleep
- **Med.** The permanent Poor/Sufficient/Optimal legend belongs in the (i).
- **Med.** A bare "84%" under the headline. Label it "30-day avg 84%".
- **Low.** Hide the wake-events row instead of showing "--".
- **Low.** `sleepStages.empty` should read "No stages: Fitbit stages sleeps over 3 hours."
- **Low.** Use sentence case for `sleep:need.*`.

### Recovery
- **Med.** Recovery is defined 3 ways. Write one definition and reuse it.
- **Low.** `insight.steady` says "baseline".
- **Low.** One comparison is worded 4 ways. Use "vs. 30-day avg".

### Strain and Training
- **High.** The Readiness info is 4 paragraphs and names brands. Cut it to 2 short paragraphs.
- **Med.** `TargetRow` shows "--", a caption and an (i). Show the reason instead, or hide the row.
- **Med.** "Load ratio --" and "VO2 max trend --". Hide them, and rename the ratio "Recent load vs. usual".
- **Low.** `strain:live.*` is unused. Delete it.

### Activity, Activities and Workouts
- **Med.** A bare average chip. Label it "avg 42%".
- **Med.** ActivityCost shows "--" and "Not enough data yet: 2 of 5". Hide it.
- **Med.** `workouts:detail.importing` and `detail.phoneOnly`. New copy: "Saved to Health Connect. Full details after the next sync." and "Saved on this phone only."
- **Low.**
  - Shorten `activities.empty`.
  - Hide "Avg strain --" and the "--" workout tiles.
  - Use one settings path and the separator "›".
  - Use one style each for range dashes and time ranges.
  - "Today's band" is ambiguous. Use "Today's range".

### Metric, Trend View and Chart
- **Med.** Captions that repeat the title or the chart: `weekdayCaption`, `targetMet`, `weekCaption` (cites the WHO) and `usualRange`.
- **Med.** The `verdict.*NoPrior` lines have no verb.
- **Med.** The Trend View verdict repeats its chip.
- **Low.**
  - "30-day average" appears twice.
  - Shorten `noneHealthConnect`.
  - Show "Days with data" only when some days are missing.
  - Cut `viewFootnote`.
  - Use sentence case for labels.
  - There are two metric pickers.

### Breathe
- **Med.** Shorten `breathe.noBand` and hide Recent sessions when it is empty.
- **Low.** RMSSD and "beat-to-beat" jargon.

### Journal, check-in and Log
- **High.** The day appears 3 times. Drop the card's date title.
- **High.** The check-in heading repeats the date. Use "How was today?"
- **Med.** "This week" is really the last 7 days, and has "No data" rows. Rename it "Last 7 days" and hide the empty rows.
- **Med.** Tiles say "None" or are blank. Pick one.
- **Med.** `card.prompt` says "today" on past days.
- **Med.** "Have a great day!" should be "Check-in saved."
- **Med.** "Check your connection" appears on local saves.
- **Med.** "Kept on this phone" appears on every sheet.
- **Med.** `bloodOxygenNote`.
- **Low.**
  - "avg" casing.
  - "No behaviours" rows.
  - The dismiss body copy.
  - `insights.split` should read "3 with · 3 without".
  - "Sleep Performance" casing.
  - A caption built by concatenating strings.
  - Optional fields are marked two ways.

### Coach
- **Med.** "Coach" in More opens the settings. Add a row that opens the chat.
- **Med.** Evidence shows raw dates, and its link repeats the card title.
- **Low.**
  - `evidence.interval`.
  - The "not medical advice" line on every chat.
  - `analyzeHint`.
  - `consentSend` is a 40-word bullet.

### Goals and Weekly plan
- **Med.** "Weekly goal" sits next to "Weekly plan". Fold Active Zone Minutes into the plan.
- **Med.** Three hint lines. Use one: "Clear a number to turn it off."
- **Med.** `sleepGoal.estimateEarly` and `sleepGoal.notEnough` are 30-40 words.
- **Med.** Goals with no data show "--" and an empty bar.
- **Low.**
  - The Off list duplicates "Edit goals".
  - `plan.pulseAge`.
  - Lowercase "nov 23".

### Reports
- **Med.** Empty Training balance and journal cards. Hide them.
- **Med.** The share text says "keep doing what you're doing" after a decline.
- **Low.** "Avg recovery" casing.
- **Low.** Share header: use "Pulse · Week of {{range}}".

### Nutrition and Food
- **High.** "Cal" and "kcal" are both used, plus an em dash. Use kcal.
- **Med.** `screen.overlap` (28 words) and `unlistedNote`.
- **Med.** `averages.last30` repeats the tile above it.
- **Med.** With no food and no burn, hide the balance card.
- **Med.** "The photo isn't kept" appears 4 times.
- **Med.** `noKeyBody` is a dead end. Add a "Set up" button.
- **Low.** Raw chart dates.

### Onboarding
- **Med.** The profile title and intro. Use "About you" and "Used for zones, sleep need and Pulse Age."
- **Med.** `form.rangesHint` is 40 words. Put it behind an (i).
- **Med.** Raw error messages.
- **Low.** "Start workout" appears on the welcome screen.
- **Low.** Shorten `welcome.private`.

### More, How Pulse works and Your data
- **Med.** "Account & settings" with no account. Use "Settings".
- **Med.** 8 groups. Merge them into about 4.
- **Med.** `behaviours.intro`.
- **Med.** `data.dailyBody`.
- **Low.**
  - Row asides.
  - The disclaimer on every explainer.
  - "in Garmin's manner".
  - Rename "Fitness, fatigue and form" to Training Load.

### Settings (left after #95)
- **Med.** DataSource has four stacked buttons. Make Sync now the primary button and the rest quiet rows.
- **Med.** The header always reads "Settings". Show the section name.
- **Med.** Delete everything and Heart-rate zones sit under Profile. Move them.
- **Med.** `zones.body` is 37 words of prose. Show the zones as rows.
- **Med.** Report a problem doesn't say error reports are off until after you type. Warn first.
- **Low.**
  - BP guideline names: "American (2017)" and "European (2023)".
  - The version appears twice.
  - Two live-HR notes.

### Shared kit
- **Med.** `KeyStatRow` shows "--" plus a reason. With a reason, drop the "--".
- **Low.**
  - `bandNotWorn.long`.
  - "Baseline stale".
  - `infoCards.sourceNote` appears in every dialog.
  - The ZoneBars skeleton is in English.
  - ErrorView's title is "Pulse".
  - Source naming is mixed (Fitbit, Fitbit app, Google Health app, your band).
  - Spec §6 still describes Strain as "one decimal, no unit".

## Rules to adopt (spec §6)

1. **Empty states.**
   - A card whose source never had data is hidden.
   - A screen whose main metric has no value shows one reason line at the hero and hides everything that depends on it.
   - Never show "--" next to a reason.
   - An `EmptyState` with a button is only for lists the owner fills. Its body is at most 8 words.
   - Say "on this day", not "today", for past days.
2. **Copy length.**
   - A permanent line is at most 12 words, and a caption at most 8.
   - Never repeat the card title, the chip or the date.
   - No citations, brand names or statistics terms outside info dialogs.
   - One name per feature, with score names capitalised.
   - One unit, dash and date style.
3. **Info button.**
   - Definitions, methods, thresholds, legends, sources and caveats go behind the (i).
   - At most 2 short paragraphs plus a band list.
   - Disclaimers appear once, in About and onboarding, plus the ECG page.
   - Every Metric and Trend View page gets a header (i) in place of its About card.
