// Energy Bank `/health/energy?d=`: the summary (level on its meter, where the day started, charged and drained), the
// day's chart, how the level compares with recent days, what charged it and the biggest drains. Home's Energy Bank card
// opens it; the design follows pulse-android's EnergyScreen.
import type { ReactElement, ReactNode } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Bed, Dumbbell, Footprints, HeartPulse, Moon, Wind, type LucideIcon } from "lucide-react-native";
import { i18n } from "@/i18n/config";
import { clock, formatValue } from "@/lib/format";
import { getEnergy, type EnergyDetailVM } from "@/queries/energyExtras";
import { EnergyBankChart, EnergyBankChartSkeleton } from "@/ui/charts/EnergyBankChart";
import { Card } from "@/ui/Card";
import { cn } from "@/ui/cn";
import { Icon } from "@/ui/Icon";
import { InsightCard } from "@/ui/metrics/InsightCard";
import { ReasonPlaceholder } from "@/ui/metrics/ReasonPlaceholder";
import { DetailShell } from "@/ui/shells/DetailShell";
import type { InfoContent } from "@/ui/shells/InfoButton";
import { MetricState } from "@/ui/shells/MetricState";
import { SectionShell } from "@/ui/shells/SectionShell";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { ENERGY_INFO } from "../_lib/info";
import { energySeries } from "../_lib/view";
import { useDayScreen } from "./day";
import { EnergySummary } from "./EnergySummary";
import { ErrorView } from "./ErrorView";

const DRAIN_ICON: Record<EnergyDetailVM["drains"][number]["kind"], LucideIcon> = { workout: Dumbbell, activity: Footprints, stress: HeartPulse };
const CHARGE_ICON: Record<EnergyDetailVM["charges"][number]["kind"], LucideIcon> = { sleep: Bed, nap: Moon, calm: Wind };

/** The page's (i): Energy Bank's own, then what Provisional means (it was a line under the summary). */
const INFO: InfoContent = {
  get title() {
    return ENERGY_INFO.title;
  },
  get body(): ReactNode {
    return (
      <>
        {ENERGY_INFO.body}
        <Text className="text-[15px] leading-[22px] text-foreground-body">{i18n.t("reasons:tag.provisionalExplain")}</Text>
      </>
    );
  },
};

/** One row of Charged by or Biggest drains: the icon, what and when, and the change in percent (the level's own unit). */
function Row({ icon, title, detail, amount, up, rule }: { icon: LucideIcon; title: string; detail: string; amount: number; up: boolean; rule: boolean }) {
  const value = `${formatValue("signedInt", up ? amount : -amount)}%`;
  return (
    <View accessible accessibilityLabel={`${title}, ${detail}, ${value}`} className={cn("min-h-14 flex-row items-center gap-3 py-2", rule && "border-t border-border")}>
      <View className="size-9 items-center justify-center rounded-full bg-fill-faint">
        <Icon icon={icon} size={18} tone="foreground-secondary" strokeWidth={1.75} />
      </View>
      <View className="min-w-0 flex-1">
        <Text numberOfLines={1} className="text-[15px] font-medium leading-5">
          {title}
        </Text>
        <Text numberOfLines={1} className="text-[13px] leading-[18px] text-muted-foreground tabular-nums">
          {detail}
        </Text>
      </View>
      <Text className={cn("font-numeric text-lg font-bold tabular-nums", up ? "text-optimal-text" : "text-warning-text")}>{value}</Text>
    </View>
  );
}

/** Three percent either way is "about usual", as on pulse-android; the title carries the difference, the body what it is measured against. */
function versusUsual(diff: number) {
  const body = i18n.t("health:energy.versusBody");
  if (diff >= 3) return { title: i18n.t("health:energy.higher", { points: formatValue("int", diff) }), body };
  if (diff <= -3) return { title: i18n.t("health:energy.lower", { points: formatValue("int", -diff) }), body };
  return { title: i18n.t("health:energy.same"), body };
}

export function EnergyScreen() {
  const { t } = useTranslation("health");
  const { data, error, reload } = useDayScreen("energy", getEnergy);
  const title = i18n.t("home:section.energyBank");
  if (!data) return error ? <ErrorView detail title={title} retry={reload} /> : <EnergyLoading />;
  const { vm, timeZone } = data;
  const span = (a: number, b: number) => t("energy.span", { from: clock(a, timeZone), to: clock(b, timeZone) });
  const usual = vm.versusUsual === null ? null : versusUsual(vm.versusUsual);
  const reason = (r: Parameters<typeof ReasonPlaceholder>[0]["reason"], meta: { nightsLeft?: number }) => <ReasonPlaceholder reason={r} nightsLeft={meta.nightsLeft} size="md" />;

  return (
    <DetailShell
      title={title}
      dateSwitcher={{ mode: "day" }}
      info={INFO}
      bodySkeleton={<ChartSkeleton />}
      summary={
        <Card className="px-4 py-4">
          <MetricState metric={vm.bank} skeleton={null} renderReason={reason}>
            {(eb) => <EnergySummary eb={eb} timeZone={timeZone} />}
          </MetricState>
        </Card>
      }
      insight={usual ? <InsightCard title={usual.title} body={usual.body} /> : undefined}
      primary={
        vm.bank.value ? (
          <SectionShell variant="card" title={t("title.throughDay")}>
            <EnergyBankChart data={{ value: energySeries(vm.bank.value), reason: null, provisional: false }} />
          </SectionShell>
        ) : undefined
      }
      secondary={[
        vm.charges.length > 0 && (
          <SectionShell key="charged" variant="card" title={t("energy.chargedBy")} info={false}>
            {vm.charges.map((c, i) => (
              <Row key={c.kind + i} icon={CHARGE_ICON[c.kind]} title={t(`energy.charge.${c.kind}`)} detail={c.start !== null && c.end !== null ? span(c.start, c.end) : t("energy.calmNote")} amount={c.amount} up rule={i > 0} />
            ))}
          </SectionShell>
        ),
        vm.drains.length > 0 && (
          <SectionShell key="drains" variant="card" title={t("energy.drains")} info={false}>
            {vm.drains.map((dr, i) => (
              <Row key={dr.start} icon={DRAIN_ICON[dr.kind]} title={dr.label} detail={span(dr.start, dr.end)} amount={dr.amount} up={false} rule={i > 0} />
            ))}
          </SectionShell>
        ),
      ].filter((x): x is ReactElement => !!x)}
    />
  );
}

function ChartSkeleton() {
  return (
    <SectionShell variant="card" title={i18n.t("health:title.throughDay")}>
      <EnergyBankChartSkeleton />
    </SectionShell>
  );
}

function EnergyLoading() {
  return (
    <DetailShell
      loading
      title={i18n.t("home:section.energyBank")}
      dateSwitcher={{ mode: "day" }}
      summary={
        <Card className="px-4 py-4">
          <Skeleton className="h-36 w-full" />
        </Card>
      }
      primary={<ChartSkeleton />}
      bodySkeleton={<ChartSkeleton />}
    />
  );
}
