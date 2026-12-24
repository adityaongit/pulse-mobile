import { i18n } from "@/i18n/config";
import { Children, cloneElement, isValidElement, useRef, useState, type ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";
import { useIsFocused } from "expo-router";
import { Text } from "../Text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { InfoContent } from "./InfoButton";
import { CollapsingHeader, type HeaderStats } from "./CollapsingHeader";
import type { DateSwitcherProps } from "./DateSwitcher";
import { DateSwitcher, useDaySwipe } from "./DateSwitcher";
import { DetailHeader, type DetailHeaderProps } from "./DetailHeader";
import { HEADER_FADE, HEADER_ROW } from "./Header";
import { ScreenScroll, type ScreenScrollProps, useCollapse } from "./ScreenScroll";
import { useShellSync } from "./ShellStatus";
import { useBodyShown, useScreenReady } from "./useScreenReady";

export type DetailShellProps = {
  title: string;
  subtitle?: string;
  info?: InfoContent;
  /** Overrides the screen Back returns to when there is no history (a deep link). */
  backHref?: string;
  /** `placement: "header"` makes the date the header title (Recovery, Strain, Sleep); else the pill sits under the header. */
  dateSwitcher?: DateSwitcherProps;
  dismiss?: DetailHeaderProps["dismiss"];
  align?: DetailHeaderProps["align"];
  titleIcon?: ReactNode;
  action?: ReactNode;
  /** The share button (src/ui/share), left of the action or info button. */
  share?: ReactNode;
  ground?: "default" | "healthspan";
  /** The hero component. With `collapse`, it must accept `compact` (or forward it to the component inside). */
  hero?: ReactNode;
  stats?: HeaderStats;
  collapse?: boolean;
  summary?: ReactNode;
  notch?: boolean;
  insight?: ReactNode;
  primary?: ReactNode;
  /** Cards in one column on a phone (the web balances them in two from 1280 px). */
  secondary?: ReactNode[];
  footer?: ReactNode;
  /** Pull to refresh (see ScreenScroll): wire it to "sync now". */
  onRefresh?: ScreenScrollProps["onRefresh"];
  /** See ScreenScroll: false when the screen floats its own action at the foot. */
  floatingAction?: boolean;
  /** A route's loading state: says "Loading…" to screen readers while skeletons show. */
  loading?: boolean;
  /** A static page with nothing to read: all of it draws in the first frame, the part below the fold too. */
  instant?: boolean;
};

export function DetailShell({ title, subtitle, info, backHref, dateSwitcher, dismiss, align, titleIcon, action, share, ground, hero, stats, collapse, summary, notch, insight, primary, secondary, footer, loading, instant, onRefresh, floatingAction }: DetailShellProps) {
  const insets = useSafeAreaInsets();
  const side = summary ?? (hero ? insight : null);
  const inHeader = dateSwitcher?.placement === "header";
  const headerProps = { title, subtitle, info, backHref, dismiss, align, titleIcon, action, share, dateTitle: inHeader ? dateSwitcher : undefined };
  const [headerHeight, setHeaderHeight] = useState(insets.top + HEADER_ROW);
  const { scrollY, threshold, onScroll, progress } = useCollapse();
  const heroBox = useRef<View>(null);
  // The compact hero, drawn in the header's second row.
  const compact = collapse && isValidElement<{ compact?: boolean }>(hero) ? cloneElement(hero, { compact: true }) : null;
  // A push renders what the first screen shows (the hero, the summary, the insight and the primary section) in its first
  // frame: the real content when the screen's result is in memory, which the tap that opened it has usually seen to
  // (src/screens/routes.ts). The sections after it are below the fold. They mount when the transition ends, so the native
  // move starts sooner and nothing is built that cannot be seen yet; no skeleton stands in for them, because nobody
  // sees that part of the page. A page whose first part does not reach the foot of the screen mounts the rest at
  // once (`fits`). Once mounted it stays.
  const ready = useScreenReady();
  const focused = useIsFocused();
  const [rest, setRest] = useState(ready || !focused || !!instant);
  if ((ready || !focused) && !rest) setRest(true);
  const windowHeight = useWindowDimensions().height;
  const fits = (bottom: number) => headerHeight + HEADER_FADE + bottom < windowHeight;
  const body = useBodyShown();
  const shellSync = useShellSync();
  // A day or week screen steps its date with a sideways swipe, as Home does.
  const onSwipe = useDaySwipe(dateSwitcher?.mode);
  const header = compact ? <CollapsingHeader {...headerProps} compact={compact} stats={stats} progress={progress} onHeight={setHeaderHeight} /> : <DetailHeader {...headerProps} onHeight={setHeaderHeight} />;

  return (
    <ScreenScroll header={header} top={headerHeight} onScroll={onScroll} healthspan={ground === "healthspan"} floatingAction={floatingAction} onRefresh={onRefresh ?? shellSync?.syncNow} onSwipe={onSwipe}>
      {body && <View removeClippedSubviews className="w-full px-4 pt-2" accessibilityState={{ busy: !!loading }}>
        {loading && <Text accessibilityLiveRegion="polite" className="absolute h-px w-px opacity-0">{title.trim() ? i18n.t("ui:loadingTitle", { title }) : i18n.t("common:loading")}</Text>}
        {dateSwitcher && !inHeader && (
          <View className="mb-6 items-center">
            <DateSwitcher {...dateSwitcher} placement="header" />
          </View>
        )}
        <View removeClippedSubviews className="gap-8" onLayout={rest ? undefined : (e) => fits(e.nativeEvent.layout.y + e.nativeEvent.layout.height) && setRest(true)}>
          {!!(hero || side) && (
            <View className="gap-6">
              {!!hero && (
                <View
                  ref={heroBox}
                  // The collapse point: the hero's bottom edge reaching the header's. Measured at rest, then fixed.
                  onLayout={() =>
                    compact &&
                    heroBox.current?.measure((_x, _y, _w, h, _pageX, y) => {
                      threshold.value = Math.max(0, y + h + scrollY.value - headerHeight);
                    })
                  }
                  className="items-center"
                >
                  {hero}
                </View>
              )}
              {!!side && (
                <View className="min-w-0">
                  {notch && !!summary && <Notch />}
                  {side}
                </View>
              )}
            </View>
          )}
          {!!(summary || !hero) && insight}
          {primary}
          {rest && secondary && secondary.length > 0 && <View removeClippedSubviews className="gap-3">{Children.toArray(secondary)}</View>}
          {rest && footer}
        </View>
      </View>}
    </ScreenScroll>
  );
}

/** The small square above a summary card, pointing at the hero (the web's rotated notch). */
function Notch() {
  return <View accessibilityElementsHidden className="absolute -top-2 left-1/2 -ml-2 size-4 rotate-45 rounded-tl-[3px] bg-card" />;
}

