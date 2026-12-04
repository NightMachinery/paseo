// YPaseo fork: see YPASEO.md. Called from the stock pipeline's beforeResolve
// (keyboard/use-shortcuts.ts). True: stock must not resolve this key.
import type { KeyboardSourceInput } from "@/keyboard/internal/sources/contract";
import { handleEvilKey, setStockChordPending } from "./engine/controller.web";

export function ypaseoEvilKeyDown(input: KeyboardSourceInput): boolean {
  return handleEvilKey(input);
}

/** Called from the stock pipeline's chordChanged: whether a stock chord is half typed. */
export function ypaseoEvilStockChord(pending: boolean): void {
  setStockChordPending(pending);
}
