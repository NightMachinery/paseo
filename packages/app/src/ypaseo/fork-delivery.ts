// YPaseo fork: see YPASEO.md (message delivery).
import { AGENT_SEND_BEHAVIOR_LABEL, getAgentSendBehavior } from "@getpaseo/protocol/agent-labels";
import type { WorkspaceDraftTabSetup } from "@/workspace-tabs/model";

// Keep only the delivery label. Parent and open-tab labels belong to the source agent.
export function forkDeliveryLabels(setup?: WorkspaceDraftTabSetup | null) {
  const behavior = getAgentSendBehavior({ [AGENT_SEND_BEHAVIOR_LABEL]: setup?.forkSendBehavior });
  return behavior ? { labels: { [AGENT_SEND_BEHAVIOR_LABEL]: behavior } } : {};
}
