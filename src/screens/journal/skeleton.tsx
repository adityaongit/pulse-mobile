// What Journal shows while its data loads, box for box with the page: the strip, then Log, Check-in, Behaviour insights
// and History. Last 7 days is left out: the page shows it only when the week has water or food.
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { Card } from "@/ui/Card";
import { Icon } from "@/ui/Icon";
import { DayStripSkeleton } from "@/ui/metrics/DayStrip";
import { InsightCardSkeleton } from "@/ui/metrics/InsightCard";
import { SectionShell } from "@/ui/shells/SectionShell";
import { Skeleton, SkeletonText } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";

export function JournalSkeleton() {
  const { t } = useTranslation("journal");
  return (
    <>
      <View accessibilityElementsHidden className="-mx-4">
        <DayStripSkeleton indicator="journal" />
      </View>
      <View accessibilityElementsHidden className="gap-8">
        <SectionShell variant="section" title={t("page.log")}>
          <View className="-mx-4 flex-row gap-2 overflow-hidden px-4">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-24 w-24 shrink-0 rounded-2xl" />
            ))}
          </View>
        </SectionShell>
        <SectionShell variant="section" title={t("page.checkIn")}>
          <Card className="px-4">
            <View className="gap-4">
              <View>
                <SkeletonText className="w-full" lh={22} fs={15} />
                <SkeletonText className="w-2/3" lh={22} fs={15} />
              </View>
              <Skeleton className="h-11 rounded-xl" />
            </View>
          </Card>
        </SectionShell>
        <SectionShell
          variant="section"
          title={t("page.insights")}
          action={<Text className="text-xs font-bold uppercase leading-4 tracking-[0.1em] text-foreground-secondary">{t("page.seeAll")}</Text>}
        >
          <InsightCardSkeleton />
        </SectionShell>
        <SectionShell variant="section" title={t("page.history")}>
          <Card className="gap-0 px-4 py-1">
            {Array.from({ length: 7 }, (_, i) => (
              <View key={i} className={i > 0 ? "min-h-13 flex-row items-center gap-3 border-t border-border py-2" : "min-h-13 flex-row items-center gap-3 py-2"}>
                <SkeletonText className="w-24" />
                <Skeleton className="ml-auto h-6 w-20 rounded-full" />
                <Icon icon={ChevronRight} size={16} tone="muted-foreground" strokeWidth={1.75} />
              </View>
            ))}
          </Card>
        </SectionShell>
      </View>
    </>
  );
}
