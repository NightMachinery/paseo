// YPaseo fork: see YPASEO.md
import {
  SidebarCalloutViewport,
  useActiveSidebarCallout,
} from "@/contexts/sidebar-callout-context";
export function ModelUpgradeCallout() {
  const active = useActiveSidebarCallout();
  return active?.id.startsWith("model-upgrade:") ? <SidebarCalloutViewport /> : null;
}
