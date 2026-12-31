// YPaseo fork: see YPASEO.md ("Follow a reply"). One chat's own choice, kept with the agent on its host.
import { useCallback, useMemo, type ComponentProps } from "react";
import { Text, View } from "react-native";
import {
  FOLLOW_REPLY_CHOICES,
  FOLLOW_REPLY_LABEL,
  getFollowReply,
  type FollowReply,
} from "@getpaseo/protocol/agent-labels";
import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { useSessionStore } from "@/stores/session-store";
import { AgentSheetChoice, agentSheetStyles, useAgentSheetSave } from "../agent-sheet-choice";

const CHOICES = {
  end: { label: "Go to the end", help: "Keep the newest line in view." },
  start: {
    label: "Stop at the first line",
    help: "Stand still once the reply's first line is at the top, while the rest arrives below.",
  },
  "start-below-mine": {
    label: "Stop below my message",
    help: "The same, with the last line of your message above it.",
  },
} as const satisfies Record<FollowReply, { label: string; help: string }>;

export function FollowReplySheet({
  serverId,
  agentId,
  onClose,
}: {
  serverId: string;
  agentId: string;
  onClose: () => void;
}) {
  const agent = useSessionStore((s) => s.sessions[serverId]?.agents.get(agentId));
  const client = useSessionStore((s) => s.sessions[serverId]?.client);
  const { saving, error, save } = useAgentSheetSave("Could not save how the chat follows replies.");
  const header = useMemo(
    () => ({
      title: "Follow replies",
      subtitle: agent?.title ? (
        <Text style={agentSheetStyles.help} numberOfLines={1}>
          {agent.title}
        </Text>
      ) : undefined,
    }),
    [agent?.title],
  );
  const choose = useCallback(
    async (value: FollowReply) =>
      client?.updateAgent(agentId, { labels: { [FOLLOW_REPLY_LABEL]: value } }),
    [agentId, client],
  );
  if (!agent || !client) return null;
  const chosen = getFollowReply(agent.labels) ?? "end";
  return (
    <AdaptiveModalSheet visible onClose={onClose} testID="follow-reply" header={header}>
      <View style={agentSheetStyles.body}>
        <Text style={agentSheetStyles.note}>
          When a reply arrives while this chat stands at its end. For this chat, on every device.
        </Text>
        {FOLLOW_REPLY_CHOICES.map((value) => (
          <FollowChoice
            key={value}
            value={value}
            checked={value === chosen}
            choose={choose}
            saving={saving}
            save={save}
          />
        ))}
        {error ? (
          <Text accessibilityRole="alert" style={agentSheetStyles.note}>
            {error}
          </Text>
        ) : null}
      </View>
    </AdaptiveModalSheet>
  );
}

function FollowChoice({
  value,
  choose,
  ...row
}: Pick<ComponentProps<typeof AgentSheetChoice>, "checked" | "saving" | "save"> & {
  value: FollowReply;
  choose: (value: FollowReply) => Promise<unknown>;
}) {
  const change = useCallback(() => choose(value), [choose, value]);
  return (
    <AgentSheetChoice
      {...row}
      {...CHOICES[value]}
      testID={`follow-reply-${value}`}
      change={change}
    />
  );
}
