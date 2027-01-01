// YPaseo fork: see YPASEO.md (old recordings). The sound a chat holds, in the context details.
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useChatSound } from "./use-chat-sound";

export function SoundLines({ serverId, agentId }: { serverId: string; agentId: string }) {
  const sound = useChatSound(serverId, agentId);
  return sound ? (
    <View testID="context-window-sound">
      <Text style={styles.line}>{sound.amount}</Text>
      <Text style={styles.line}>{sound.whenFull}</Text>
    </View>
  ) : null;
}

const styles = StyleSheet.create((theme) => ({
  line: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    lineHeight: theme.fontSize.sm * 1.4,
  },
}));
