// More `/more` (spec §7.14, U21): four groups, then About. Settings (each part of Settings, the check-in's behaviours and
// the coach's settings), Tools (the coach's chat and the two live sessions), Reports and trends, Help and data.
// No row carries an aside: the label says where it goes.
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Activity, Bluetooth, BookOpen, BotMessageSquare, CalendarRange, ChartLine, Database, ListChecks, Palette, Plug, SlidersHorizontal, Target, UserRound, Wind } from "lucide-react-native";
import { SCORING_VERSION } from "@/pipeline";
import { APP_VERSION } from "@/queries/settings";
import { LinkList, MORE_COLUMN, type LinkListRow } from "@/ui/shells/LinkList";
import { PageShell } from "@/ui/shells/PageShell";
import { About } from "./About";

/** The More tab's key; Home prefetches it with getMore. */
export const MORE_KEY = ["more"] as const;

export function MoreScreen() {
  const { t } = useTranslation("more");
  const groups: [string, LinkListRow[]][] = [
    [
      t("group.settings"),
      [
        { icon: UserRound, label: t("row.profile"), href: "/settings?s=profile" },
        { icon: Plug, label: t("row.dataSource"), href: "/settings?s=source" },
        { icon: Palette, label: t("row.app"), href: "/settings?s=app" },
        { icon: Bluetooth, label: t("row.liveHeartRate"), href: "/settings?s=live" },
        { icon: Target, label: t("row.goals"), href: "/settings?s=goals" },
        { icon: ListChecks, label: t("row.behaviours"), href: "/more/behaviours" },
        { icon: SlidersHorizontal, label: t("row.coachSettings"), href: "/coach/settings" },
      ],
    ],
    [
      t("group.tools"),
      [
        { icon: BotMessageSquare, label: t("row.coach"), href: "/coach" },
        { icon: Wind, label: t("row.breathe"), href: "/breathe" },
        { icon: Activity, label: t("row.liveWorkout"), href: "/workout-live" },
      ],
    ],
    [
      t("group.reports"),
      [
        { icon: CalendarRange, label: t("row.reports"), href: "/reports" },
        { icon: ChartLine, label: t("row.trends"), href: "/trends" },
      ],
    ],
    [
      t("group.help"),
      [
        { icon: BookOpen, label: t("row.howPulseWorks"), href: "/more/how-it-works" },
        { icon: Database, label: t("row.yourData"), href: "/more/data" },
      ],
    ],
  ];
  return (
    <PageShell title={t("title")}>
      {/* One column, as Settings: a list reads top to bottom. */}
      <View className={MORE_COLUMN}>
        {groups.map(([title, rows]) => (
          <LinkList key={title} title={title} rows={rows} />
        ))}
        <About version={APP_VERSION} scoringVersion={SCORING_VERSION} />
      </View>
    </PageShell>
  );
}
