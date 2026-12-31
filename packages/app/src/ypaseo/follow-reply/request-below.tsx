import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { getStatusDotColor } from "@/utils/status-dot-color";

/**
 * YPaseo fork: see YPASEO.md ("Follow a reply"). A chat that stands still at a reply's first line
 * can have a permission request or a question below what is visible. The round button that goes to
 * the end then carries the same amber dot as a chat that waits for an answer.
 */
export function RequestBelowDot() {
  return <View style={styles.dot} pointerEvents="none" testID="scroll-to-bottom-request" />;
}

/** The button's name for a screen reader, which cannot see the dot. */
export function scrollToBottomLabel(label: string, requestBelow: boolean): string {
  return requestBelow ? `${label}. A request waits for your answer` : label;
}

const styles = StyleSheet.create((theme) => ({
  dot: {
    position: "absolute",
    top: 0,
    right: 0,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: theme.colors.surface0,
    backgroundColor: getStatusDotColor({ theme, bucket: "needs_input" }) ?? undefined,
  },
}));
