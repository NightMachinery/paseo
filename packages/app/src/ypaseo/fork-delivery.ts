// YPaseo fork: see YPASEO.md (message delivery, chat display).
import {
  AGENT_SEND_BEHAVIOR_LABEL,
  CHAT_DISPLAY_LABEL,
  getAgentSendBehavior,
  getChatDisplay,
  type AgentLabelSource,
} from "@getpaseo/protocol/agent-labels";
import type { WorkspaceDraftTabSetup } from "@/workspace-tabs/model";

/** The source agent's own choices that its fork keeps. */
export type ForkChoices = Pick<WorkspaceDraftTabSetup, "forkSendBehavior" | "forkChatDisplay">;

export function forkChoices(labels: AgentLabelSource["labels"]): ForkChoices {
  return {
    forkSendBehavior: getAgentSendBehavior(labels),
    forkChatDisplay: getChatDisplay(labels),
  };
}

// Keep only these labels. Parent and open-tab labels belong to the source agent.
export function forkDeliveryLabels(setup?: ForkChoices | null) {
  const behavior = getAgentSendBehavior({ [AGENT_SEND_BEHAVIOR_LABEL]: setup?.forkSendBehavior });
  const display = getChatDisplay({ [CHAT_DISPLAY_LABEL]: setup?.forkChatDisplay });
  if (!behavior && !display) return {};
  return {
    labels: {
      ...(behavior ? { [AGENT_SEND_BEHAVIOR_LABEL]: behavior } : {}),
      ...(display ? { [CHAT_DISPLAY_LABEL]: display } : {}),
    },
  };
}
