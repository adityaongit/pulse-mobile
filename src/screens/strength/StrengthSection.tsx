// An activity's muscular section (Strength Trainer): the sets logged for it with their load against the usual session,
// the muscles worked, each exercise's sets with estimated 1RM and records; on a strength workout with no sets, the banner
// that opens the set logger. Strain stays heart-rate based.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { FEATURES } from "@/lib/features";
import { muscleName } from "@/lib/exercises";
import { getWorkoutStrength, resolveStrengthId } from "@/queries/strength";
import { NOTE } from "@/screens/labs/parts";
import { useScreen } from "@/screens/useScreen";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { CAPTION, StatusChip, ValueUnit } from "@/ui/metrics/primitives";
import { push } from "@/ui/navigate";
import { SectionShell } from "@/ui/shells/SectionShell";
import { Text } from "@/ui/Text";
import { MuscleMap } from "./MuscleMap";
import { loadText, weightText } from "./parts";

/** The set logger for a workout: its sets are stored under `id`, new ones timed at `startTs` (seconds) unless live. */
export const strengthLogHref = (id: string, startTs: number, live = false) => `/workout/strength/${encodeURIComponent(id)}?start=${Math.floor(startTs)}${live ? "&live=1" : ""}`;

export function StrengthSection({ activityId, startTs, strength }: { activityId: string; startTs: number; strength: boolean }) {
  const { t } = useTranslation("strength");
  const { data } = useScreen(
    async (ctx) => {
      const id = await resolveStrengthId(ctx, activityId);
      return { id, vm: await getWorkoutStrength(ctx, id) };
    },
    ["workoutStrength", activityId],
  );
  if (!FEATURES.strengthTrainer || !data) return null;
  const { id, vm } = data;
  const href = strengthLogHref(id, startTs);
  if (!vm) {
    if (!strength) return null;
    return (
      <Card className="gap-3 p-4">
        <Text className="text-[15px] leading-[22px] text-foreground-secondary">{t("section.banner")}</Text>
        <Button variant="secondary" size="sm" className="self-start" onPress={() => push(href)}>
          {t("section.log")}
        </Button>
      </Card>
    );
  }
  const pct = vm.load != null && vm.usual ? Math.round((vm.load / vm.usual) * 100) : null;
  const worked = t("section.worked", { muscles: vm.muscles.map((m) => muscleName(m.muscle)).join(", ") });
  return (
    <SectionShell variant="section" title={t("section.title")}>
      <Card className="gap-3 p-4">
        {FEATURES.muscularLoad && vm.load != null && (
          <View className="gap-1">
            <ValueUnit value={loadText(vm.load)} unit={t("section.load")} className="font-numeric text-[28px] font-bold leading-9" />
            <Text className={NOTE}>{pct != null ? t("section.vsUsual", { pct: `${pct} %`, count: vm.usualSessions }) : t("section.noUsual")}</Text>
          </View>
        )}
        {FEATURES.muscularLoad && vm.muscles.length > 0 && (
          <View className="gap-2">
            <Text className={CAPTION}>{t("section.muscles")}</Text>
            <MuscleMap depth={Object.fromEntries(vm.muscles.map((m) => [m.muscle, m.load / vm.muscles[0]!.load]))} legend={{ light: t("section.mapLess"), deep: t("section.mapMore"), none: t("section.mapNone") }} summary={worked} />
            <Text className={NOTE}>{worked}</Text>
          </View>
        )}
        {vm.blocks.map((b) => (
          <View key={b.exerciseId} className="gap-0.5">
            <View className="flex-row items-center gap-2">
              <Text className="flex-1 text-[15px] font-medium leading-[22px]">{b.name}</Text>
              {b.pr && <StatusChip tone="optimal">{t("section.record")}</StatusChip>}
            </View>
            <Text className={NOTE}>{b.sets.map((s) => (s.weightKg ? `${s.reps} × ${weightText(s.weightKg)}` : `${s.reps}`)).join(" · ")}</Text>
            {b.bestE1rm != null && <Text className={NOTE}>{t("section.e1rm", { value: weightText(b.bestE1rm) })}</Text>}
          </View>
        ))}
        {vm.unknownLoad > 0 && <Text className={NOTE}>{t("section.unknown", { count: vm.unknownLoad })}</Text>}
        <View className="flex-row flex-wrap gap-2">
          <Button variant="secondary" size="sm" onPress={() => push(href)}>
            {t("section.edit")}
          </Button>
          <Button variant="outline" size="sm" onPress={() => push("/strength/history")}>
            {t("section.history")}
          </Button>
        </View>
        <Text className={NOTE}>{t("section.strain")}</Text>
      </Card>
    </SectionShell>
  );
}
