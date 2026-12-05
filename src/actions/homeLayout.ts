// Edit Home's layout: the modules' order and which are hidden, kept on the phone as My Dashboard's choice is
// (./dashboard.ts): AsyncStorage "pulse.home.layout", read once, the default layout stored as nothing.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { DEFAULT_LAYOUT, isDefaultLayout, resolveLayout, type HomeLayout } from "@/lib/homeLayout";

export const HOME_LAYOUT_KEY = "pulse.home.layout";

let saved: HomeLayout | undefined;

export async function homeLayout(): Promise<HomeLayout> {
  if (saved === undefined) {
    const raw = await AsyncStorage.getItem(HOME_LAYOUT_KEY).catch(() => null);
    try {
      saved = resolveLayout(raw ? JSON.parse(raw) : null);
    } catch {
      saved = DEFAULT_LAYOUT;
    }
  }
  return saved;
}

export async function saveHomeLayout(layout: HomeLayout): Promise<void> {
  const l = resolveLayout(layout);
  if (isDefaultLayout(l)) await AsyncStorage.removeItem(HOME_LAYOUT_KEY);
  else await AsyncStorage.setItem(HOME_LAYOUT_KEY, JSON.stringify(l));
  saved = l;
}
