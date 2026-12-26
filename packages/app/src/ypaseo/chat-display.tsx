// YPaseo fork: see YPASEO.md (chat display). One chat's own choice, kept with the agent on its host.
import { useCallback, useMemo, type ComponentProps } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import {
  CHAT_DISPLAY_CHOICES,
  CHAT_DISPLAY_LABEL,
  getChatDisplay,
  type ChatDisplayChoice,
} from "@getpaseo/protocol/agent-labels";
import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { useSettings, type ChatDisplay } from "@/hooks/use-settings";
import { useSessionStore } from "@/stores/session-store";
import { AgentSheetChoice, agentSheetStyles, useAgentSheetSave } from "./agent-sheet-choice";

const HELP = {
  default: "Follow this app's setting, under Settings, Chat.",
  full: "Show every message and tool call.",
  collapseToolCalls: "Group the tool calls between messages.",
  collapseTurns: "Show only the last message of each finished turn.",
} as const;

/** What the chat shows: its own choice, else this app's. */
export function useChatDisplay(serverId: string, agentId: string): ChatDisplay {
  const appWide = useSettings((settings) => settings.chatDisplay);
  const own = useSessionStore((s) =>
    getChatDisplay(s.sessions[serverId]?.agents.get(agentId)?.labels),
  );
  return own ?? appWide;
}

export function ChatDisplaySheet({
  serverId,
  agentId,
  onClose,
}: {
  serverId: string;
  agentId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const appWide = useSettings((settings) => settings.chatDisplay);
  const agent = useSessionStore((s) => s.sessions[serverId]?.agents.get(agentId));
  const client = useSessionStore((s) => s.sessions[serverId]?.client);
  const { saving, error, save } = useAgentSheetSave("Could not save the chat display.");
  const header = useMemo(
    () => ({
      title: "Chat display",
      subtitle: agent?.title ? (
        <Text style={agentSheetStyles.help} numberOfLines={1}>
          {agent.title}
        </Text>
      ) : undefined,
    }),
    [agent?.title],
  );
  const choose = useCallback(
    async (value: ChatDisplayChoice) =>
      client?.updateAgent(agentId, { labels: { [CHAT_DISPLAY_LABEL]: value } }),
    [agentId, client],
  );
  if (!agent || !client) return null;
  const chosen = getChatDisplay(agent.labels) ?? "default";
  const name = (display: ChatDisplay) => t(`settings.general.chatDisplay.options.${display}`);
  return (
    <AdaptiveModalSheet visible onClose={onClose} testID="chat-display" header={header}>
      <View style={agentSheetStyles.body}>
        <Text style={agentSheetStyles.note}>For this chat, on every device.</Text>
        {CHAT_DISPLAY_CHOICES.map((value) => (
          <DisplayChoice
            key={value}
            value={value}
            label={value === "default" ? `Default (${name(appWide).toLowerCase()})` : name(value)}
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

function DisplayChoice({
  value,
  choose,
  ...row
}: Pick<ComponentProps<typeof AgentSheetChoice>, "label" | "checked" | "saving" | "save"> & {
  value: ChatDisplayChoice;
  choose: (value: ChatDisplayChoice) => Promise<unknown>;
}) {
  const change = useCallback(() => choose(value), [choose, value]);
  return (
    <AgentSheetChoice
      {...row}
      testID={`chat-display-${value}`}
      help={HELP[value]}
      change={change}
    />
  );
}
