// YPaseo fork: see YPASEO.md. Evil's command registry and keymap, built once from the built-in
// keymap file (M2 adds the user's file over it). Dispatch, which-key, M-x and help all read these.
import { MODE_COMMANDS } from "../commands/modes.web";
import { createCommandRegistry, type CommandRegistry } from "../commands/registry";
import { REGION_COMMANDS } from "../commands/regions.web";
import { SCROLL_COMMANDS } from "../commands/scroll.web";
import { STOCK_COMMANDS } from "../commands/stock-commands";
import { DEFAULT_KEYS } from "../keymap/default-keys";
import { allBindings, buildKeymap, type Binding, type Keymap } from "../keymap/effective";
import { readKeyFile } from "../keymap/keyfile";

export const EVIL_COMMAND_DEFINITIONS = [
  ...MODE_COMMANDS,
  ...REGION_COMMANDS,
  ...SCROLL_COMMANDS,
  ...STOCK_COMMANDS,
];

interface EvilRuntime {
  registry: CommandRegistry;
  keymap: Keymap;
  bindings: readonly Binding[];
}

let runtime: EvilRuntime | null = null;

/** The registry and keymap; a broken built-in keymap is a bug, so it throws. */
export function getEvilRuntime(): EvilRuntime {
  if (!runtime) {
    const registry = createCommandRegistry(EVIL_COMMAND_DEFINITIONS);
    const keymap = buildKeymap({
      base: readKeyFile(DEFAULT_KEYS),
      user: null,
      commands: registry.ids(),
    });
    runtime = { registry, keymap, bindings: allBindings(keymap) };
  }
  return runtime;
}

/** The chords that run a command anywhere, shortest first. */
export function keysForCommand(command: string): string[] {
  const keys = getEvilRuntime()
    .bindings.filter((binding) => binding.command === command)
    .sort((a, b) => a.seq.length - b.seq.length)
    .map((binding) => binding.keys);
  return [...new Set(keys)];
}
