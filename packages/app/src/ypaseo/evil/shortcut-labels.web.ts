// YPaseo fork: see YPASEO.md. Hooks into Paseo's key labels (keyboard/keyboard-shortcuts.ts):
// while modal keys are on, a stock shortcut whose combo evil reads itself is shown with evil's key
// for the same action (commands/stock-labels.ts has the rule). With modal keys off, and in the
// compact layout where evil does not run, every label is stock.
import {
  DEFAULT_BINDINGS,
  getBindingIdForAction,
  resolveShortcutKeysForAction,
  type ShortcutOverrides,
} from "@/keyboard/keyboard-shortcuts";
import type { ShortcutKey } from "@/utils/format-shortcut";
import { BINDING_ACTION_COMMANDS } from "./commands/stock";
import { evilLabelForKeymap } from "./commands/stock-labels";
import { getEvilAppState } from "./engine/app-state";
import type { Keymap } from "./keymap/effective";
import { isYpaseoEvilEnabled } from "./settings";

/** The keymap in force. engine/runtime.web.ts sets it each time a keymap is put in force; this
 * module does not import the runtime, because the stock key tables import this module and the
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

/** Set while the stock resolver runs for us, so the hook inside it steps aside. */
let resolvingStock = false;

/** The keymap whose labels apply now: none with modal keys off or in the compact layout. */
function activeSource(): Keymap | null {
  return isYpaseoEvilEnabled() && !getEvilAppState().isCompact ? source : null;
}

function commandForAction(action: string): string | null {
  for (const [id, mapping] of Object.entries(BINDING_ACTION_COMMANDS)) {
    if (id === action) return mapping.command;
  }
  return null;
}

/**
 * The keys a stock surface (a tooltip, the command center, the settings rows) shows for a help
 * id; undefined leaves it to stock.
 */
export function ypaseoEvilShortcutKeys(
  helpId: string,
  overrides: ShortcutOverrides,
  platform: { isMac: boolean; usesDesktopBindings: boolean },
): ShortcutKey[][] | null | undefined {
  const from = activeSource();
  if (resolvingStock || !from) {
    return undefined;
  }
  const bindingId = getBindingIdForAction(helpId, platform);
  const action = DEFAULT_BINDINGS.find((binding) => binding.id === bindingId)?.action;
  if (!action) {
    return undefined;
  }
  resolvingStock = true;
  let stock: ShortcutKey[][] | null;
  try {
    stock = resolveShortcutKeysForAction(helpId, overrides, platform);
  } finally {
    resolvingStock = false;
  }
  return evilLabelForKeymap({
    keymap: from,
    command: commandForAction(action),
    stock,
    isMac: platform.isMac,
  });
}

/** The keys a row of the stock shortcuts dialog shows for a binding's action. */
export function ypaseoEvilHelpChord(
  action: string,
  stock: ShortcutKey[][] | null,
  platform: { isMac: boolean },
): ShortcutKey[][] | null {
  const from = activeSource();
  return from
    ? evilLabelForKeymap({
        keymap: from,
        command: commandForAction(action),
        stock,
        isMac: platform.isMac,
      })
    : stock;
}
