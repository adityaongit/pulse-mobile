// Pieces the blood work, metabolic and trend pages share: a titled group of card rows (rows that aren't all links), a
// result's value as printed, and the tones of flags and trend levels.
import type { ReactNode } from "react";
import { View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { i18n } from "@/i18n/config";
import type { ChipTone } from "@/lib/bands";
import type { Flag } from "@/lib/labs";
import { FORMATS } from "@/lib/format";
import type { TrendLevel } from "@/queries/log";
import { CARD_CLASS, CardFill, useCardStyle } from "@/ui/Card";
import { cn } from "@/ui/cn";
import { Icon } from "@/ui/Icon";
import { StatusChip } from "@/ui/metrics/primitives";
import { push } from "@/ui/navigate";
import { Press } from "@/ui/Press";
import { GROUP_LABEL } from "@/ui/shells/LinkList";
import { Text } from "@/ui/Text";

export const BODY = "text-[15px] leading-[22px] text-foreground-secondary";
export const NOTE = "text-[13px] leading-[18px] text-muted-foreground";

/** A caps group label over its card rows. */
export function Group({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <View accessibilityLabel={title} className={cn("min-w-0 gap-2", className)}>
      <Text accessibilityRole="header" className={GROUP_LABEL}>
        {title}
      </Text>
      <View className="gap-2">{children}</View>
    </View>
  );
}

/** One card row: a label and a line under it, an aside on the right; a link when `href` is given. */
export function Row({ label, description, aside, href, onPress }: { label: string; description?: string | null; aside?: ReactNode; href?: string; onPress?: () => void }) {
  const shadow = useCardStyle();
  const body = (
    <>
      <CardFill />
      <View className="min-w-0 flex-1">
        <Text className="text-[15px] leading-[22px]">{label}</Text>
        {!!description && <Text className={cn("mt-0.5", NOTE)}>{description}</Text>}
      </View>
      {aside}
      {!!href && <Icon icon={ChevronRight} size={20} tone="muted-foreground" />}
    </>
  );
  const cls = cn(CARD_CLASS, "min-h-13 flex-row items-center gap-3 px-4 py-3");
  if (!href && !onPress) return <View className={cls} style={shadow}>{body}</View>;
  return (
    <Press activeScale={0.96} accessibilityRole={href ? "link" : "button"} onPress={() => (href ? push(href) : onPress?.())} className={cls} style={shadow}>
      {body}
    </Press>
  );
}

/** A number at its catalogue precision (or up to 2 decimals), with the printed bound sign. */
export function valueText(v: number, decimals = 2, cmp?: "<" | ">" | null) {
  const f = new Intl.NumberFormat(undefined, { maximumFractionDigits: decimals });
  return `${cmp ?? ""}${f.format(v)}`;
}
export const grouped = (v: number) => FORMATS.grouped(v);

export const FLAG_TONE: Record<Exclude<Flag, null>, ChipTone> = { high: "warning", low: "warning" };
export function FlagChip({ flag }: { flag: Flag }) {
  if (!flag) return null;
  return <StatusChip tone={FLAG_TONE[flag]}>{i18n.t(`labs:panel.${flag}`)}</StatusChip>;
}

export const LEVEL_TONE: Record<TrendLevel, ChipTone> = { typical: "optimal", higher: "warning", not_enough_data: "neutral" };

/** A range as "70–99", "≥ 40" or "≤ 3". */
export function rangeText(low: number | null | undefined, high: number | null | undefined, decimals = 2) {
  const f = (v: number) => valueText(v, decimals);
  if (low != null && high != null) return `${f(low)}–${f(high)}`;
  if (low != null) return `≥ ${f(low)}`;
  if (high != null) return `≤ ${f(high)}`;
  return "";
}
