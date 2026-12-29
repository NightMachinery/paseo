// YPaseo fork: see YPASEO.md. Native Pressable consumes the press that ends a hold.
import type { GestureResponderEvent } from "react-native";

const consume = () => false;
export function useWordHold(onLongPress: (event: GestureResponderEvent) => void) {
  return { consume, onLongPress };
}
