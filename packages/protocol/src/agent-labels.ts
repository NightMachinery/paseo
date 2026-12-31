import type { AgentAddress } from "./addresses.js";
export const PARENT_SERVER_ID_LABEL = "paseo.parent-server-id";
export const PARENT_AGENT_ID_LABEL = "paseo.parent-agent-id";
const OPEN_AGENT_TAB_LABEL_PREFIX = "paseo.open-agent-tab.";

export function getOpenAgentTabLabel(clientId: string): string {
  return `${OPEN_AGENT_TAB_LABEL_PREFIX}${clientId}`;
}

export function isOpenAgentTabLabel(label: string): boolean {
  return label.startsWith(OPEN_AGENT_TAB_LABEL_PREFIX);
}

export interface AgentLabelSource {
  labels?: Record<string, unknown> | null;
}

export function getParentAgentIdFromLabels(labels: Record<string, unknown> | null | undefined) {
  const parentAgentId = labels?.[PARENT_AGENT_ID_LABEL];
  return typeof parentAgentId === "string" && parentAgentId.trim().length > 0
    ? parentAgentId.trim()
    : null;
}

export function isDelegatedAgent(agent: AgentLabelSource): boolean {
  return getParentAgentIdFromLabels(agent.labels) !== null;
}

export function hasOpenAgentTab(labels: Record<string, unknown> | null | undefined): boolean {
  return Object.entries(labels ?? {}).some(
    ([label, value]) => isOpenAgentTabLabel(label) && value === "true",
  );
}

// Absent parent server label means the same host.
export function getParentAddressFromLabels(
  labels: Record<string, unknown> | null | undefined,
  serverId: string,
): AgentAddress | null {
  const agentId = getParentAgentIdFromLabels(labels);
  if (!agentId) return null;
  const parentServerId = labels?.[PARENT_SERVER_ID_LABEL];
  return {
    serverId:
      typeof parentServerId === "string" && parentServerId.trim()
        ? parentServerId.trim()
        : serverId,
    agentId,
  };
}
export function parentAddressLabels(parent: AgentAddress): Record<string, string> {
  return { [PARENT_AGENT_ID_LABEL]: parent.agentId, [PARENT_SERVER_ID_LABEL]: parent.serverId };
}

// YPaseo fork: see YPASEO.md (message delivery).
export const AGENT_SEND_BEHAVIOR_LABEL = "ypaseo.agent-send-behavior";
export const AGENT_SEND_BEHAVIORS = ["default", "queue", "steer", "interrupt"] as const;
export const INSTANT_DELIVERY_CHOICES = ["default", "on", "off"] as const;

export function getAgentSendBehavior(labels: AgentLabelSource["labels"]) {
  const value = labels?.[AGENT_SEND_BEHAVIOR_LABEL];
  return value === "queue" || value === "steer" || value === "interrupt" ? value : undefined;
}

// YPaseo fork: see YPASEO.md (chat display). How much of the agent's work its chat shows; without
// the label, or with "default", each app's own setting decides.
export const CHAT_DISPLAY_LABEL = "ypaseo.chat-display";
export const CHAT_DISPLAY_CHOICES = [
  "default",
  "full",
  "collapseToolCalls",
  "collapseTurns",
] as const;
export type ChatDisplayChoice = (typeof CHAT_DISPLAY_CHOICES)[number];

export function getChatDisplay(labels: AgentLabelSource["labels"]) {
  const value = labels?.[CHAT_DISPLAY_LABEL];
  return value === "full" || value === "collapseToolCalls" || value === "collapseTurns"
    ? value
    : undefined;
}

// YPaseo fork: see YPASEO.md (follow a reply). How far a chat that stands at its end moves with a
// reply: to the end, or until the reply's first line is at the top. Without the label, to the end.
export const FOLLOW_REPLY_LABEL = "ypaseo.follow-reply";
export const FOLLOW_REPLY_CHOICES = ["end", "start", "start-below-mine"] as const;
export type FollowReply = (typeof FOLLOW_REPLY_CHOICES)[number];

export function readFollowReply(value: unknown): FollowReply | undefined {
  return FOLLOW_REPLY_CHOICES.find((choice) => choice === value);
}
export const getFollowReply = (labels: AgentLabelSource["labels"]) =>
  readFollowReply(labels?.[FOLLOW_REPLY_LABEL]);

export function instantDeliveryValue(value: unknown) {
  if (typeof value !== "boolean") return "default";
  return value ? "on" : "off";
}
export function instantDeliveryPatch(value: (typeof INSTANT_DELIVERY_CHOICES)[number]) {
  return { instant_delivery: value === "default" ? null : value === "on" };
}
