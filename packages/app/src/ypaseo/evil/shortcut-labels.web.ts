// YPaseo fork: see YPASEO.md. Hooks into Paseo's key labels (`displayKeysFor` in
// keyboard/internal/keybinding-registry.ts and the rows in core-actions/internal/sections.ts):
// while modal keys are on, a stock shortcut whose combo evil reads itself is shown with evil's key
// for the same action (commands/stock-labels.ts has the rule). With modal keys off, and in the
// compact layout where evil does not run, every label is stock.
import type { ShortcutKey } from "@/utils/format-shortcut";
import { CORE_ACTION_COMMANDS } from "./commands/core-action-commands";
import { evilLabelForKeymap } from "./commands/stock-labels";
import { getEvilAppState } from "./engine/app-state";
import type { Keymap } from "./keymap/effective";
import { isYpaseoEvilEnabled } from "./settings";

/** The keymap in force. engine/runtime.web.ts sets it each time a keymap is put in force; this
 * module does not import the runtime, because the keybinding registry imports this module and the
 * runtime imports half the app. */
let source: Keymap | null = null;
const listeners = new Set<() => void>();

/** Puts a keymap in force for the labels and tells the subscribers (ui/stock-label-refresh). */
export function setEvilLabelKeymap(next: Keymap): void {
  source = next;
  for (const listener of listeners) listener();
}

export function subscribeEvilLabels(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The keys a stock surface (a tooltip, the command center, a shortcuts row) shows for an action. */
export function ypaseoEvilShortcutKeys(
  actionId: string,
  stock: ShortcutKey[][] | null,
  platform: { isMac: boolean },
): ShortcutKey[][] | null {
  if (!source || !isYpaseoEvilEnabled() || getEvilAppState().isCompact) {
    return stock;
  }
  return evilLabelForKeymap({
    keymap: source,
    command: CORE_ACTION_COMMANDS[actionId]?.command ?? null,
    stock,
    isMac: platform.isMac,
  });
}
