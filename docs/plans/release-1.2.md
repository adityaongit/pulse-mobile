# Release 1.2 plan

The follow-ups from 1.1.0 (2026-12-26), one commit each on `feat/release-1.2`, into `develop`. The release is planned for
about a week after 1.1.0 (1.1.0 went out on 2026-12-25). Each needs a check on the phone first.

1. **Strain Target** (#165): fix 20 in `docs/engine-plan.md`. The range follows the person's own base, skips days without
   strain and stops at 100 (SCORING_VERSION 41, so the first run after the update rescores the history).
   *Phone check:* on Home and Strain, the target sits near a usual day's strain, and past days have new targets.
2. **Edit or dismiss a detected activity** (#164): a detected row opens a page (`src/screens/activity/DetectedPage.tsx`)
   with its type, start and length, Save as workout, and Not an activity. A dismissal is a logged entry of Pulse's
   (`src/queries/detected.ts`), so a rescore keeps it and the backup carries it.
   *Phone check:* save one with a changed type and time, and see it come back as one workout; dismiss one, sync, and see
   it stay away.
