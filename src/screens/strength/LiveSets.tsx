// A strength workout being recorded: the sets logged so far and the way into the set logger, where each set carries
// the time it is added (Strength Trainer).
import { useTranslation } from "react-i18next";
import { FEATURES } from "@/lib/features";
import { useScreen } from "@/screens/useScreen";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { push } from "@/ui/navigate";
import { Text } from "@/ui/Text";
import { strengthLogHref } from "./StrengthSection";

export function LiveSets({ workoutId, startTs }: { workoutId: string; startTs: number }) {
  const { t } = useTranslation("strength");
  const { data } = useScreen((ctx) => ctx.store.workouts.sets(workoutId), ["liveSets", workoutId]);
  if (!FEATURES.strengthTrainer) return null;
  const n = data?.length ?? 0;
  return (
    <Card className="gap-3 p-4">
      <Text className="text-[15px] leading-[22px] text-foreground-secondary">{n ? t("live.sets", { count: n }) : t("section.banner")}</Text>
      <Button variant="secondary" size="sm" className="self-start" onPress={() => push(strengthLogHref(workoutId, startTs, true))}>
        {n ? t("section.edit") : t("section.log")}
      </Button>
    </Card>
  );
}
