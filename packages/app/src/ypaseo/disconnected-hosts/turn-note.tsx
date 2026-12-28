// YPaseo fork: see YPASEO.md (Disconnected hosts). Stands where the chat's "working" loader and
// timer stand, for a turn that was running when the app last reached the host.
import type { ReactElement } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { DisconnectedMark } from "./mark";

// Fork-only text, in English only (YPASEO.md: no locale files).
const NOTE = "Disconnected · was working when last seen";

export function DisconnectedTurnNote(): ReactElement {
  return (
    <View style={styles.row} testID="turn-disconnected-note">
      <DisconnectedMark />
      <Text style={styles.text}>{NOTE}</Text>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  text: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
}));
