// YPaseo fork: see YPASEO.md (message delivery).
import { useCallback, useMemo, useState } from "react";
import { PressHighlight } from "@/components/ui/press-highlight";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { Check, Mail } from "lucide-react-native";
import { create } from "zustand";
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

interface Target {
  serverId: string;
  agentId: string;
}
const useTarget = create<{ target: Target | null }>(() => ({ target: null }));
const close = () => useTarget.setState({ target: null });

export function useMessageDelivery(serverId: string | null) {
  const supported = useSessionStore(
    (s) => !!serverId && !!s.sessions[serverId]?.serverInfo?.features?.messageDelivery,
  );
  const open = useCallback(
    (agentId: string) => {
      if (serverId) useTarget.setState({ target: { serverId, agentId } });
    },
    [serverId],
  );
  return supported ? open : undefined;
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
const Selected = withUnistyles(Check, (theme) => ({
  size: theme.iconSize.md,
  color: theme.colors.foreground,
}));

export function MessageDeliveryButton({ serverId, agentId }: Target) {
  const open = useMessageDelivery(serverId);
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

export function MessageDeliveryMenu({ serverId, focused }: { serverId: string; focused: boolean }) {
  const target = useTarget((s) => s.target);
  if (!focused || !target || target.serverId !== serverId) return null;
  return <DeliverySheet {...target} key={target.agentId} />;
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

function DeliverySheet({ serverId, agentId }: Target) {
  const agent = useSessionStore((s) => s.sessions[serverId]?.agents.get(agentId));
  const client = useSessionStore((s) => s.sessions[serverId]?.client);
  const host = useSessionStore((s) => s.sessions[serverId]?.serverInfo?.features?.messageDelivery);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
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
  const save = useCallback(async (change: () => Promise<unknown>) => {
    setSaving(true);
    setError("");
    try {
      await change();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save message delivery.");
    } finally {
      setSaving(false);
    }
  }, []);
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
      <DeliveryChoice
        key={id}
        id={id}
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
      onClose={close}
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
function DeliveryChoice({
  id,
  label,
  help,
  checked,
  change,
  saving,
  save,
}: {
  id: string;
  label: string;
  help: string;
  checked: boolean;
  change: () => Promise<unknown>;
  saving: boolean;
  save: (change: () => Promise<unknown>) => Promise<void>;
}) {
  const select = useCallback(() => void save(change), [change, save]);
  const state = useMemo(() => ({ checked, disabled: saving }), [checked, saving]);
  const style = checked ? [styles.row, styles.highlight] : styles.row;
  return (
    <PressHighlight
      testID={"message-delivery-" + id}
      accessibilityRole="radio"
      aria-checked={checked}
      accessibilityState={state}
      accessibilityLabel={label}
      accessibilityHint={help}
      disabled={saving}
      onPress={select}
      style={style}
    >
      <View style={styles.copy}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.help}>{help}</Text>
      </View>
      {checked ? <Selected /> : null}
    </PressHighlight>
  );
}

const styles = StyleSheet.create((theme) => ({
  body: { paddingHorizontal: theme.spacing[3], paddingBottom: theme.spacing[4] },
  heading: {
    fontSize: theme.fontSize.base,
    fontWeight: "600",
    color: theme.colors.foreground,
    marginHorizontal: theme.spacing[3],
    marginTop: theme.spacing[3],
    marginBottom: theme.spacing[2],
  },
  note: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
    marginHorizontal: theme.spacing[3],
    marginBottom: theme.spacing[2],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    gap: theme.spacing[2],
    borderRadius: theme.borderRadius.md,
  },
  highlight: { backgroundColor: theme.colors.surface2 },
  copy: { flex: 1, gap: theme.spacing[1] },
  label: { fontSize: theme.fontSize.base, color: theme.colors.foreground },
  help: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
}));
