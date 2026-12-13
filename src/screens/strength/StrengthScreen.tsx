// The Strength page `/strength/history` (Strength Trainer): each muscle's freshness on a muscle map, the last 28 days,
// records, recent sessions and every exercise's best estimated 1RM. Pulse-only; docs/algorithms/muscular-load.md.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { muscleName } from "@/lib/exercises";
import { DAY, formatDay } from "@/lib/format";
import { getStrength, type StrengthVM } from "@/queries/strength";
import { BODY, Group, NOTE, Row } from "@/screens/labs/parts";
import { LoadError } from "@/screens/trends/parts";
import { useScreen } from "@/screens/useScreen";
import { Card } from "@/ui/Card";
import { Sparkline } from "@/ui/metrics/Sparkline";
import { StatusChip } from "@/ui/metrics/primitives";
import { DetailShell } from "@/ui/shells/DetailShell";
import { MORE_COLUMN } from "@/ui/shells/LinkList";
import { Text } from "@/ui/Text";
import { MuscleMap } from "./MuscleMap";
import { loadText, weightText } from "./parts";

/** Below this freshness a muscle counts as still recovering. */
export const TIRED_BELOW = 0.85;

export function StrengthScreen() {
  const { t } = useTranslation("strength");
  const { data: vm, error, reload } = useScreen(getStrength, ["strength"]);
  if (error && !vm) return <LoadError title={t("page.title")} reload={reload} />;
  return (
    <DetailShell
      title={t("page.title")}
      loading={!vm}
      primary={
        vm &&
        (!vm.any ? (
          <Card className="p-4">
            <Text className={BODY}>{t("page.empty")}</Text>
          </Card>
        ) : (
          <View className={MORE_COLUMN}>
            <Freshness vm={vm} />
            {vm.records.length > 0 && (
              <Group title={t("page.records")}>
                {vm.records.map((r) => (
                  <Row key={r.setId} label={r.name} description={t("page.recordLine", { date: formatDay(r.day, DAY.short), e1rm: weightText(r.e1rm), previous: weightText(r.previous) })} />
                ))}
              </Group>
            )}
            <Group title={t("page.sessions")}>
              {vm.sessions.map((s) => (
                <Row key={s.workoutId} label={formatDay(s.day, DAY.short)} description={t("page.sessionLine", { sets: s.sets, load: loadText(s.load) })} href={s.href} />
              ))}
            </Group>
            <Group title={t("page.exercises")}>
              {vm.exercises.map((x) => (
                <Row
                  key={x.exerciseId}
                  label={x.name}
                  description={x.best ? t("page.exerciseLine", { e1rm: weightText(x.best.e1rm), date: formatDay(x.best.day, DAY.short), count: x.sessions }) : t("page.exerciseNoLoad", { count: x.sessions })}
                  aside={
                    x.points.length > 1 ? (
                      <View className="h-8 w-20">
                        <Sparkline values={x.points.map((p) => p.e1rm)} className="h-8 w-20" />
                      </View>
                    ) : undefined
                  }
                />
              ))}
            </Group>
            <Text className={NOTE}>{t("page.note")}</Text>
          </View>
        ))
      }
    />
  );
}

function Freshness({ vm }: { vm: StrengthVM }) {
  const { t } = useTranslation("strength");
  const known = vm.muscles.filter((m) => m.freshness != null).sort((a, b) => a.freshness! - b.freshness!);
  const tired = known.filter((m) => m.freshness! < TIRED_BELOW);
  const summary = tired.length ? t("page.tired", { muscles: tired.map((m) => muscleName(m.muscle)).join(", ") }) : t("page.allFresh");
  return (
    <Group title={t("page.fresh")}>
      <Card className="gap-3 p-4">
        <MuscleMap
          depth={Object.fromEntries(vm.muscles.map((m) => [m.muscle, m.freshness == null ? null : 1 - m.freshness]))}
          legend={{ light: t("page.legendFresh"), deep: t("page.legendTired"), none: t("page.legendNone") }}
          summary={summary}
        />
        <Text className={BODY}>{summary}</Text>
        <Text className={NOTE}>{t("page.last28", { count: vm.last28.sessions, load: loadText(vm.last28.load) })}</Text>
        <Text className={NOTE}>{t("page.freshIntro")}</Text>
      </Card>
      {known.map((m) => (
        <Row key={m.muscle} label={muscleName(m.muscle)} aside={<StatusChip tone={m.freshness! < TIRED_BELOW ? "warning" : "optimal"}>{t("page.freshPct", { pct: `${Math.round(m.freshness! * 100)} %` })}</StatusChip>} />
      ))}
    </Group>
  );
}
