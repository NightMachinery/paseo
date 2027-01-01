// YPaseo fork: see YPASEO.md (microphone hold). The dot on the microphone button while it is open.
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useMicHoldUntil } from "./preferences";

export function MicHoldDot() {
  const isHeld = useMicHoldUntil((state) => state.until !== null);
  if (!isHeld) return null;
  return (
    <View
      style={styles.dot}
      pointerEvents="none"
      accessibilityLabel="The microphone is kept open"
      testID="mic-hold-dot"
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  dot: {
    position: "absolute",
    top: 2,
    right: 2,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.palette.amber[500],
  },
}));
