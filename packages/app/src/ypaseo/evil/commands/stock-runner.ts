// YPaseo fork: see YPASEO.md. The stock shortcut pipeline's private router and performer
// (`routeAndPerformShortcut` in keyboard/use-shortcuts.ts), handed to evil by one line there, so
// evil runs stock binding actions through exactly the routing a stock key press gets.
import type { KeyboardShortcutPayload } from "@/keyboard/actions";

export interface StockShortcutRun {
  action: string;
  payload: KeyboardShortcutPayload;
  captureFocusRestore: () => void;
}

export type StockShortcutRunner = (input: StockShortcutRun) => boolean;

let runner: StockShortcutRunner | null = null;

export function setYpaseoShortcutRunner(next: StockShortcutRunner | null): void {
  runner = next;
}

export function getYpaseoShortcutRunner(): StockShortcutRunner | null {
  return runner;
}
