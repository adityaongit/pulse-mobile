import { useTranslation } from "react-i18next";
import { Search } from "lucide-react-native";
import { dayHref } from "@/lib/url";
import { Icon } from "../Icon";
import { push } from "../navigate";
import { Press } from "../Press";
import { useSelectedDay } from "./DateSwitcher";
import { useShellCalendar } from "./ShellStatus";

/** The tab roots' search button (spec §7.28): 44 px, opens `/search`, carrying the selected day when it is a past one. */
export function SearchButton() {
  const { t } = useTranslation("search");
  const { today } = useShellCalendar();
  const [d] = useSelectedDay();
  return (
    <Press
      activeBg="bg-fill-hover"
      accessibilityRole="button"
      accessibilityLabel={t("title.search")}
      onPress={() => push(today ? dayHref("/search", d, today) : "/search")}
      className="size-11 items-center justify-center rounded-full"
    >
      <Icon icon={Search} size={22} tone="foreground" strokeWidth={1.75} />
    </Press>
  );
}
