// "Build your first Pulse Age" (docs/onboarding.md, Baro's Age checklist): in place of Pace of Aging until the first
// Pulse Age exists, what it is waiting for.
import { View } from "react-native";
import { Check, Circle } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { MIN_FACTORS } from "@/core/engine/pulseAge";
import type { HealthspanVM } from "@/queries/types";
import { Icon } from "@/ui/Icon";
import { CAPTION } from "@/ui/metrics/primitives";
import { SectionShell } from "@/ui/shells/SectionShell";
import { Text } from "@/ui/Text";

const GROUPS = ["sleep", "strain", "fitness"] as const;

function Row({ done, title, detail }: { done: boolean; title: string; detail: string }) {
  const { t } = useTranslation("health");
  return (
    <View accessibilityLabel={t(done ? "firstAge.rowAriaDone" : "firstAge.rowAria", { title, detail })} className="min-h-11 flex-row items-center gap-3">
      <Icon icon={done ? Check : Circle} size={18} tone={done ? "optimal" : "muted-foreground"} strokeWidth={2} />
      <View className="min-w-0 flex-1">
        <Text className="text-[15px] font-semibold leading-5">{title}</Text>
        <Text className={CAPTION}>{detail}</Text>
      </View>
    </View>
  );
}

export function FirstAge({ vm }: { vm: HealthspanVM }) {
  const { t } = useTranslation("health");
  const measured = vm.measuredFactors;
  return (
    <SectionShell variant="card" title={t("firstAge.title")} info={false}>
      <View className="gap-2">
        <Text className={CAPTION}>{t("firstAge.requirement", { minimum: MIN_FACTORS })}</Text>
        {measured && GROUPS.map((group) => {
          const all = vm.contributors.filter((c) => c.group === group);
          if (!all.length) return null;
          const ready = all.filter((c) => measured.includes(c.key)).length;
          return <Row key={group} done={ready === all.length} title={t(`group.${group}`)} detail={t("firstAge.measuresReady", { ready, total: all.length })} />;
        })}
      </View>
    </SectionShell>
  );
}
