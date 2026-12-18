// Heart rate moved into Health Monitor (2026-12-06): old links, widgets and search results land there on the same day.
import { Redirect, useLocalSearchParams, type Href } from "expo-router";

export default function HeartRateRedirect() {
  const { d } = useLocalSearchParams<{ d?: string }>();
  return <Redirect href={(d ? `/health/monitor?d=${encodeURIComponent(d)}` : "/health/monitor") as Href} />;
}
