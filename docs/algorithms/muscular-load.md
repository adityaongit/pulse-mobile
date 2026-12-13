# Muscular load (Strength Trainer)

The Strength Trainer lets the owner log the sets of a strength workout: during it (from the live workout screen), or
afterwards on the workout recorded in Pulse or the one imported from Health Connect. From the sets Pulse works out each
session's load, the load on each muscle, how much of it is still fading, estimated one-repetition maximums and records.
Everything is computed when a screen opens: nothing goes through the pipeline, `SCORING_VERSION` is unchanged and
Strain stays heart-rate based. The load sits beside Strain; it is never added to it.

Code: `src/core/algorithms/muscularLoad.ts` (settings in `muscularConfig`), the catalogue `src/lib/exercises.ts`, the
view models `src/queries/strength.ts`, the write `src/actions/strength.ts`. Sets live in the workouts database
(`pulse-workouts.db`, table `strength_sets`), so a Health Connect re-import never touches them; deleting or discarding a
recorded workout deletes its sets.

```mermaid
flowchart LR
  S[Set: reps, weight, RPE] --> K[kg moved: weight, or share of body weight + added]
  K --> L[Set load = kg × reps × effort]
  L --> M[Per muscle: primary 1, secondary 0.5]
  L --> W[Session load]
  W --> U[vs the usual session: mean of the 28 days before]
  M --> F[Fatigue: exp decay, τ 72 h large / 48 h small]
  F --> R[Freshness = 1 − fatigue / usual muscle load]
  S --> E[Epley e1RM] --> P[Record: beats every earlier set]
```

## Sets and where they are kept

A set is `{ exerciseId, setIndex, reps, weightKg, rpe, ts }` (`StrengthSet`, `src/data/types.ts`). `exerciseId` is a
catalogue key or `custom:<name>` for the owner's own exercise. The logger saves a workout's sets as a whole
(`saveSets` replaces them). Sets logged afterwards carry the workout's start; sets logged during a live workout carry the
moment they were added.

An imported activity that is the Health Connect copy of a workout recorded in Pulse (the session Pulse wrote back,
`RecordedWorkout.hcId`) keeps its sets under the recorded workout's id, so both pages show the same sets
(`resolveStrengthId`).

## The catalogue

`src/lib/exercises.ts` lists 104 exercises by equipment (barbell, dumbbell, kettlebell, machine, cable, bodyweight),
each with its primary and secondary muscles among 15 groups: chest, shoulders, biceps, triceps, forearms, lats, upper
back, lower back, abs, obliques, glutes, quads, hamstrings, calves, adductors. Keys are stored with the sets; never
rename one. A custom exercise counts load but no muscle.

For a bodyweight exercise the catalogue gives the share of body weight one repetition moves (a push-up 0.65, a pull-up
or a dip 1, a crunch 0.25 and so on). **These shares are Pulse's own rough estimates, not measurements**; they make
bodyweight work count, and added weight (a vest, a belt) counts on top. Body weight is the latest weight reading on or
before the set's day; with none, a bodyweight set counts no load and the activity says so.

## Load

- **kg moved** (`movedKg`): the weight; for a bodyweight exercise, body weight × its share + added weight. Unknown
  (null) without a weight on a loaded exercise or without a body weight.
- **Effort** (`effortOf`): RPE / 8, kept within 0.5 and 1.25; 1 without an RPE. RPE 8 (about two repetitions left) is
  the reference. This scaling is Pulse's own rule, not a published model.
- **Set load** (`setLoad`) = kg moved × reps × effort: the volume load lifters use (weight × repetitions), scaled by
  effort.
- **Per muscle** (`spread`): all of a set's load to each primary muscle, half to each secondary one.
- **Session load** (`sessionsOf`): the sum of a workout's set loads. **The usual session** (`usualSession`) is the mean
  load of the sessions in the 28 days before; per muscle, the mean over those sessions that worked it. The activity shows
  the session as a percent of the usual one once there is one.

## Freshness

Each set's load on a muscle fades exponentially: `load × exp(−hours / τ)`, τ 72 hours for the large groups (chest, lats,
upper back, lower back, glutes, quads, hamstrings) and 48 hours for the others. The time constants are Pulse's own
choice, in the range of the 48 to 72 hours often given for recovery between hard sessions of a muscle group; they are
not fitted to the owner.

Freshness = 1 − fatigue / the usual session's load on that muscle, kept within 0 and 1: 0 means at least a whole usual
session's load is still fading, 1 that it has faded. A muscle without a usual session (never worked in the last 28 days)
has none and is drawn grey. Below 0.85 the page lists it as still recovering.

## One-repetition maximum and records

Epley (1985): e1RM = weight × (1 + reps / 30); a single is the weight itself. For a bodyweight exercise the weight is
the kg moved. A set is a **record** when its e1RM beats every earlier set of the same exercise; the first set of an
exercise is no record. Estimates from high repetitions are rough, as with any formula of this kind.

## Screens

- **Set logger** `/workout/strength/[id]?start=&live=`: exercise blocks of sets (reps, weight in the owner's units,
  optional RPE), add set copies the previous one, the exercise picker (search by name or muscle, recent picks, the
  catalogue by equipment, a custom exercise).
- **Activity** (imported `/activity/[id]` and recorded `/workout/[id]`): on a strength workout without sets, a banner
  that opens the logger; with sets, the muscular section (load and the usual session, a muscle map of the session,
  each exercise's sets with e1RM and records).
- **Live workout**: on a strength workout, the sets logged so far and the way into the logger.
- **Strength** `/strength/history` (from the "+" menu, the Health tab card and the activity): the freshness map, the last
  28 days, records, sessions and each exercise's best e1RM with its trend.
- **Coach**: `get_strength`.
