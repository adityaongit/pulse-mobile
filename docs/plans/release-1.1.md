# Release 1.1 plan

The features that go in the next release, from the open GitHub issues and r/Pulse (2026-12-19). They are done one by one, as
commits on `fix/vo2-trend-day-swipe` (PR #156, into `develop`), and crossed off here as each lands. Each needs a check on the
phone before the release.

## Small

1. ~~**Swipe steps the day on every dated screen** (#155).~~ Done: `useDaySwipe` in `DetailShell`.
2. ~~**Hide the Journal's buttons**, not only its Home card (r/Pulse 1ymdxxt): a switch in Settings that hides the Journal's
   entry points.~~ Done: Settings › App › Show Journal hides the tab, Home's card and the check-in button.
3. ~~**Personal records** (#24): highest and lowest HRV, most steps, best Recovery and the like, from the stored history.~~
   Done: a Personal records card on Trends, the highest and lowest day of the chosen metric over two years.
4. ~~**Use the mood and period logs** (#151): the Coach reads them, and mood joins the behaviour insights.~~ Done: the
   Coach's `get_day` carries the day's moods, symptoms, period and ovulation tests; "Pleasant mood" is a behaviour in journal
   impact and Insights (SCORING_VERSION 40).
5. ~~**Save a detected activity as a workout** (#98): writes the exercise session to Health Connect with `saveExercise`.~~
   Done: the detected row's card has Save as workout (`src/actions/detected.ts`).

## Medium

6. ~~**Weekly goals for runs and workouts** (#145): counts with a minimum length per session in the Weekly Plan, and progress in
   Week in Review.~~ Done: Runs and Workouts targets (off by default), a shortest-session setting (20 min), and both rows in
   Week in Review when on.
7. ~~**Heart rate alerts during a workout** (#108): a vibration and notification when live heart rate leaves the chosen zone.~~
   Done: pick a zone (or Off) on Start; the recording service vibrates after 10 s outside it, at most once a minute
   (long below, three short above), screen off included. Vibration only: the recording notification is already up.
   Needs a phone test with a strap.
8. ~~**Running totals** (#83): weekly and monthly distance and time, and a run against earlier runs.~~ Done: picking
   Runs, Walks or Rides on Activities shows this week and month against the ones before; a session's page names it
   when it is the longest or fastest of the last 10.
9. ~~**Hungarian** (#52): `hu` in every namespace. Machine-translated, so it needs a native speaker's review.~~ Done:
   all 25 namespaces, Magyar in the picker (Beta until a native speaker signs it off in `REVIEWED`).
10. ~~**Heart rate home widget** (#158): the latest reading on the widget's refresh, live while a Bluetooth session runs.~~
    Done: the Heart rate widget metric already showed the latest Health Connect reading; now, while a Bluetooth link is
    live with the app running, the strap's bpm and 30-minute trace are pushed to it once a minute. During a recorded
    workout the native service owns the strap, so the widget shows the Health Connect reading then.

## Large

11. ~~**Backup and restore** (#109): export everything Pulse holds that Health Connect does not (journal, logs, recorded
    workouts, settings, goals, profile) to one file, and import it on a new phone.~~ Done: More › Your data › Backup.
    Back up shares one JSON file (profile without the photo, journal and tags, Pulse-made logs, finished recorded
    workouts with heart rate, Coach chats and memories, the settings in `BACKUP_SETTINGS`); Restore picks one with the
    system picker, asks first, writes it and reruns the scores. Never the Coach key or Health Connect tokens.

## Added during the work

12. ~~**AMOLED launch screen**: the launch screen in the app's theme, black under AMOLED black.~~ Done: Android 13+ gets
    the app's splash theme for the next start (`modules/pulse-splash`, `plugins/withSplashThemes.js`); needs a new build.

## Done also

- VO2 max trend needs readings spread over 14 days (SCORING_VERSION 39).
