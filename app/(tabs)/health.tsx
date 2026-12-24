import { HealthScreen } from "@/screens/health/HealthScreen";
import { useWarmLinks } from "@/screens/useWarmLinks";

/** The hub's cards, each a tap away: their screens' data loads while the hub sits idle. */
const LINKS = ["/health/monitor", "/health/stress", "/health/energy", "/health/fitness", "/health/healthspan"] as const;

export default function Health() {
  useWarmLinks(LINKS);
  return <HealthScreen />;
}
