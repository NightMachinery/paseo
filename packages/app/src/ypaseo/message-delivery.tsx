// YPaseo fork: see YPASEO.md (message delivery).
import { useCallback, useMemo } from "react";
import { Text, View } from "react-native";
import { withUnistyles } from "react-native-unistyles";
import Mail from "lucide-react-native/icons/mail";
import {
  AGENT_SEND_BEHAVIOR_LABEL,
  AGENT_SEND_BEHAVIORS,
  INSTANT_DELIVERY_CHOICES,
  getAgentSendBehavior,
  instantDeliveryValue,
  instantDeliveryPatch,
} from "@getpaseo/protocol/agent-labels";
import { AdaptiveModalSheet, FULL_SHEET_SNAP_POINTS } from "@/components/adaptive-modal-sheet";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { useSessionStore } from "@/stores/session-store";
import { useAgentSheets } from "./agent-sheet-target";
import {
  AgentSheetChoice,
  agentSheetStyles as styles,
  useAgentSheetSave,
} from "./agent-sheet-choice";

interface Target {
  serverId: string;
  agentId: string;
}
const behavior = {
  queue: "Wait for the turn to end",
  steer: "Join the turn",
  interrupt: "Interrupt",
};
const explanation = {
  default: "Follow the host setting for incoming messages.",
  queue: "Run the message after earlier queued work.",
  steer: "Send the message into the running turn.",
  interrupt: "Stop the turn and start a new one with the message.",
};
const instantLabels = { default: "Default", on: "On", off: "Off" };
const instant = {
  default: "Follow instant_interrupt in Codex config.toml.",
  on: "Read immediately, even while a command runs.",
  off: "Read after the current step finishes.",
};

const DeliveryIcon = withUnistyles(Mail, (theme) => ({
  size: theme.iconSize.sm,
  color: theme.colors.foreground,
}));

export function MessageDeliveryButton({ serverId, agentId }: Target) {
  const open = useAgentSheets(serverId).find((sheet) => sheet.kind === "message-delivery")?.open;
  const fromAgents = useSessionStore((s) =>
    getAgentSendBehavior(s.sessions[serverId]?.agents.get(agentId)?.labels),
  );
  const speed = useSessionStore((s) => {
    const agent = s.sessions[serverId]?.agents.get(agentId);
    return instantDeliveryValue(
      agent?.provider === "codex" ? agent.options?.instant_delivery : undefined,
    );
  });
  const show = useCallback(() => open?.(agentId), [agentId, open]);
  if (!open || (!fromAgents && speed === "default")) return null;
  const label = [
    "Message delivery",
    fromAgents && "Messages from agents: " + behavior[fromAgents],
    speed !== "default" && "Instant delivery: " + speed,
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <ToolbarButton
      compact
      testID="message-delivery-button"
      label={label}
      tooltipSide="top"
      onPress={show}
    >
      <DeliveryIcon />
    </ToolbarButton>
  );
}

function deliveryNotice(status: unknown) {
  switch (status) {
    case "turn":
      return "Waiting for this turn to end.";
    case "background":
      return "Waiting for background work to finish.";
    case "failed":
      return "Codex could not apply the change. The previous setting is still active. Select a setting to retry.";
    default:
      return "";
  }
}

export function DeliverySheet({ serverId, agentId, onClose }: Target & { onClose: () => void }) {
  const agent = useSessionStore((s) => s.sessions[serverId]?.agents.get(agentId));
  const client = useSessionStore((s) => s.sessions[serverId]?.client);
  const host = useSessionStore((s) => s.sessions[serverId]?.serverInfo?.features?.messageDelivery);
  const { saving, error, save } = useAgentSheetSave("Could not save message delivery.");
  const header = useMemo(
    () => ({
      title: "Message delivery",
      subtitle: agent?.title ? (
        <Text style={styles.help} numberOfLines={1}>
          {agent.title}
        </Text>
      ) : undefined,
    }),
    [agent?.title],
  );
  if (!agent || !client || !host) return null;
  const fromAgents = getAgentSendBehavior(agent.labels) ?? "default";
  const speed = instantDeliveryValue(agent.options?.instant_delivery);
  const status = agent.runtimeInfo?.extra?.instantDeliveryStatus;
  const notice = deliveryNotice(status);

  function choice(
    id: string,
    label: string,
    help: string,
    checked: boolean,
    change: () => Promise<unknown>,
  ) {
    return (
      <AgentSheetChoice
        key={id}
        testID={"message-delivery-" + id}
        label={label}
        help={help}
        checked={checked}
        change={change}
        saving={saving}
        save={save}
      />
    );
  }
  return (
    <AdaptiveModalSheet
      visible
      onClose={onClose}
      testID="message-delivery"
      header={header}
      snapPoints={agent.provider === "codex" ? FULL_SHEET_SNAP_POINTS : undefined}
    >
      <View style={styles.body}>
        <Text style={styles.heading}>Messages from agents</Text>
        <Text style={styles.note}>
          Covers the notice that an agent it started has finished, too.
        </Text>
        {AGENT_SEND_BEHAVIORS.map((value) =>
          choice(
            "agents-" + value,
            value === "default"
              ? "Default (" + behavior[host.defaultBehavior].toLowerCase() + ")"
              : behavior[value],
            explanation[value],
            value === fromAgents,
            () => client.updateAgent(agentId, { labels: { [AGENT_SEND_BEHAVIOR_LABEL]: value } }),
          ),
        )}
        {agent.provider === "codex" ? (
          <>
            <Text style={styles.heading}>Instant delivery</Text>
            <Text style={styles.note}>
              Applies to every message that joins the turn, including yours. On can cut off an
              answer Codex is writing.
            </Text>
            {notice ? (
              <Text accessibilityLiveRegion="polite" style={styles.note}>
                {notice}
              </Text>
            ) : null}
            {INSTANT_DELIVERY_CHOICES.map((value) =>
              choice(
                "instant-" + value,
                instantLabels[value],
                instant[value],
                value === speed,
                () =>
                  client.setAgentOptions(agentId, instantDeliveryPatch(value), {
                    expectedProvider: "codex",
                  }),
              ),
            )}
          </>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={styles.note}>
            {error}
          </Text>
        ) : null}
      </View>
    </AdaptiveModalSheet>
  );
}
