// YPaseo fork: see YPASEO.md (Disconnected hosts). The mark of an agent on a host the app
// cannot reach: a hollow grey circle, so it reads as neither a state nor a quiet agent's dot.
import type { ReactElement } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { getStatusDotColor } from "@/utils/status-dot-color";
import { STATUS_INDICATOR_DOT_SIZE } from "@/utils/status-indicator-geometry";

export function DisconnectedMark(): ReactElement {
  return <View style={styles.mark} testID="disconnected-mark" />;
}

const styles = StyleSheet.create((theme) => ({
  mark: {
    width: STATUS_INDICATOR_DOT_SIZE,
    height: STATUS_INDICATOR_DOT_SIZE,
    borderRadius: theme.borderRadius.full,
    borderWidth: 1.5,
    borderColor: getStatusDotColor({ theme, bucket: "disconnected" }) ?? undefined,
  },
}));
