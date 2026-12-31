// YPaseo fork: see YPASEO.md (message delivery, chat display, compaction limits).
import {
  AGENT_SEND_BEHAVIOR_LABEL,
  CHAT_DISPLAY_LABEL,
  FOLLOW_REPLY_LABEL,
  getAgentSendBehavior,
  getChatDisplay,
  getFollowReply,
  readFollowReply,
  type AgentLabelSource,
} from "@getpaseo/protocol/agent-labels";
import { agentCompaction, compactionLabels } from "@getpaseo/protocol/ypaseo/compaction";
import type { WorkspaceDraftTabSetup } from "@/workspace-tabs/model";

/** The source agent's own choices that its fork keeps. */
export type ForkChoices = Pick<
  WorkspaceDraftTabSetup,
  "forkSendBehavior" | "forkChatDisplay" | "forkFollowReply" | "compaction"
>;

export function forkChoices(labels: AgentLabelSource["labels"]): ForkChoices {
  const compaction = compactionLabels(agentCompaction(labels));
  return {
    forkSendBehavior: getAgentSendBehavior(labels),
    forkChatDisplay: getChatDisplay(labels),
    forkFollowReply: getFollowReply(labels),
    ...(Object.keys(compaction).length > 0 ? { compaction } : {}),
  };
}

// Keep only these labels. Parent and open-tab labels belong to the source agent.
export function forkDeliveryLabels(setup?: ForkChoices | null) {
  const behavior = getAgentSendBehavior({ [AGENT_SEND_BEHAVIOR_LABEL]: setup?.forkSendBehavior });
  const display = getChatDisplay({ [CHAT_DISPLAY_LABEL]: setup?.forkChatDisplay });
  const follow = readFollowReply(setup?.forkFollowReply);
  const labels = {
    ...compactionLabels(agentCompaction(setup?.compaction)),
    ...(behavior ? { [AGENT_SEND_BEHAVIOR_LABEL]: behavior } : {}),
    ...(display ? { [CHAT_DISPLAY_LABEL]: display } : {}),
    ...(follow ? { [FOLLOW_REPLY_LABEL]: follow } : {}),
  };
  return Object.keys(labels).length > 0 ? { labels } : {};
}
