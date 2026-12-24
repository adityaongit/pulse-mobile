# Release 1.2 plan

The follow-ups from 1.1.0 (released 2026-12-25), one commit each on `feat/release-1.2`, into `develop`. The release is
planned for about a week later. Each needs a check on the phone first.

1. **Strain Target** (#165): fix 20 in `docs/engine-plan.md`. The range follows the person's own base, skips days without
   strain and stops at 100 (SCORING_VERSION 41, so the first run after the update rescores the history).
   *Phone check:* on Home and Strain, the target sits near a usual day's strain, and past days have new targets.
2. **Edit or dismiss a detected activity** (#164): a detected row opens a page (`src/screens/activity/DetectedPage.tsx`)
   with its type, start and length, Save as workout, and Not an activity. A dismissal is a logged entry of Pulse's
   (`src/queries/detected.ts`), so a rescore keeps it and the backup carries it.
   *Phone check:* save one with a changed type and time, and see it come back as one workout; dismiss one, sync, and see
   it stay away.
3. **Heart-rate alerts: own limits and sound** (#166): on Start activity, bpm beside the zones takes a low limit, a high
   limit or both, and the alert is a vibration, a sound or both (`src/live/hrAlert.ts`, `AlertSound.kt`). Native change:
   needs a new build.
   *Phone check, with a strap:* the sound through the speaker and headphones, over music, with the screen off; the Start
   screen on a small phone with the keyboard open.
