// YPaseo fork: see YPASEO.md. The way from one box to the next: down the screen. After the last one
// the keyboard closes, so that the composer's Send button is free.
import { useEffect, type RefObject } from "react";
import type { View } from "react-native";
import type { EditingTextInputHandle } from "@/components/ui/text-input";
import { measureInWindow } from "@/keyboard/shift";

type Box = RefObject<EditingTextInputHandle | null>;
const mounted = new Set<Box>();

async function placeOf(box: Box) {
  const view = box.current?.getNativeRef() as View | null | undefined;
  return view ? { box, ...(await measureInWindow(view)) } : null;
}

async function focusNext(from: Box, step: 1 | -1): Promise<void> {
  const places = (await Promise.all([...mounted].map(placeOf)))
    .filter((place) => place !== null)
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const next = places[places.findIndex(({ box }) => box === from) + step];
  if (next) next.box.current?.focus();
  else from.current?.blur();
}

export function focusNextBox(box: Box, step: 1 | -1): boolean {
  void focusNext(box, step);
  return true;
}

/** The native box grows by itself; it only has to be known here. */
export function useFittingBox(box: Box, _text: string, _inWidth: boolean): void {
  useEffect(() => {
    mounted.add(box);
    return () => void mounted.delete(box);
  }, [box]);
}
