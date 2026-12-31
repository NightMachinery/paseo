// YPaseo fork: see YPASEO.md (compaction limits). Says that a full meter is where the chat compacts,
// not where the model's window ends.
import { Text } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useSessionStore } from "@/stores/session-store";
import { chatCompaction } from "./view";

export function CompactionLine({
  serverId,
  agentId,
  maxTokens,
}: {
  serverId: string;
  agentId: string;
  maxTokens: number;
}) {
  const point = useSessionStore((s) => {
    const chat = chatCompaction(s.sessions[serverId]?.agents.get(agentId)?.runtimeInfo?.extra);
    return chat?.limit ?? chat?.own;
  });
  return point === maxTokens ? (
    <Text style={styles.line} testID="context-window-compaction">
      Compacts at 100%.
    </Text>
  ) : null;
}

const styles = StyleSheet.create((theme) => ({
  line: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    lineHeight: theme.fontSize.sm * 1.4,
  },
}));
