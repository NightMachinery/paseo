import { useContext } from "react";
import { KeyboardTargetShiftContext, KeyboardTranslationContext } from "./context";
import { resolveKeyboardLift } from "./policy";

/** How far the nearest KeyboardTranslateView lifts its content, now or once the motion ends. */
export function useTargetKeyboardLift(): number {
  const shift = useContext(KeyboardTargetShiftContext);
  const { translation } = useContext(KeyboardTranslationContext);
  return resolveKeyboardLift({ shift, ...translation });
}
