// YPaseo fork: see YPASEO.md. React Native Web's long press suppresses every synthetic
// click until another pointer press, including the keyboard commands and hints.
import { useCallback, useEffect, useRef } from "react";

interface Pointer {
  nativeEvent: Pick<PointerEvent, "button" | "clientX" | "clientY" | "pageX" | "pageY">;
}

const HOLD_MS = 450;
/** A finger or a hand that moves this far is scrolling or selecting. */
const HOLD_SLOP = 10;

/** Handlers for a button that also reacts to being held, with a finger or the mouse. */
export function useWordHold(onHold: (event: Pointer) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const from = useRef({ x: 0, y: 0 });
  const held = useRef(false);
  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  const onPointerDown = useCallback(
    (pointer: Pointer) => {
      const event = pointer.nativeEvent;
      cancel();
      held.current = false;
      if (event.button !== 0) return;
      from.current = { x: event.clientX, y: event.clientY };
      timer.current = setTimeout(() => {
        timer.current = null;
        held.current = true;
        onHold(pointer);
      }, HOLD_MS);
    },
    [cancel, onHold],
  );
  const onPointerMove = useCallback(
    (pointer: Pointer) => {
      const event = pointer.nativeEvent;
      const { x, y } = from.current;
      if (Math.hypot(event.clientX - x, event.clientY - y) > HOLD_SLOP) cancel();
    },
    [cancel],
  );
  /** True once for the click that ends a hold. */
  const consume = useCallback(() => {
    const was = held.current;
    held.current = false;
    return was;
  }, []);
  return { onPointerDown, onPointerMove, onPointerUp: cancel, onPointerCancel: cancel, consume };
}
