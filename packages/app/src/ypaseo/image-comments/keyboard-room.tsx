// YPaseo fork: see YPASEO.md (comments on images). The height a phone's keyboard takes.
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useKeyboardShift } from "@/keyboard/shift";

export function KeyboardRoom() {
  const { layoutShift } = useKeyboardShift();
  const style = useAnimatedStyle(() => ({ height: layoutShift.value }));
  return <Animated.View style={style} />;
}
