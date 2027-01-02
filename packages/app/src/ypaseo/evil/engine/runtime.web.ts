// YPaseo fork: see YPASEO.md. Evil's command registry and the keymap in force: the built-in keymap
// file, with the user's keys.edn over it once it loads (keymap/user-keys.ts). Dispatch, which-key,
// M-x and help all read these.
import { HELP_COMMANDS } from "../commands/help-commands.web";
import { KEYMAP_FILE_COMMANDS } from "../commands/keymap-file";
import { ATTENTION_COMMANDS } from "../commands/attention.web";
import { CONTEXT_ACTION_COMMANDS } from "../commands/context-actions.web";
import { PAGE_ACTION_COMMANDS } from "../commands/page-actions.web";
import { DIALOG_COMMANDS } from "../commands/dialog.web";
import { HINT_COMMANDS } from "../commands/hints.web";
import { LIST_COMMANDS } from "../commands/list-adapters.web";
import { MODE_COMMANDS } from "../commands/modes.web";
import { PERMISSION_COMMANDS } from "../commands/permission.web";
import { createCommandRegistry, type CommandRegistry } from "../commands/registry";
import { REGION_COMMANDS } from "../commands/regions.web";
import { SCROLL_COMMANDS } from "../commands/scroll.web";
import { PICKER_COMMANDS } from "../commands/pickers.web";
import { INSERT_AGENT_ID_COMMANDS } from "../commands/insert-agent-id.web";
import { STARTER_COMMANDS } from "../commands/workspace-starter.web";
import { SPEECH_COMMANDS } from "../commands/speech.web";
import { RECENT_COMMANDS } from "../commands/recent-places.web";
import { SIDEBAR_ACTION_COMMANDS } from "../commands/sidebar-actions.web";
import { STOCK_COMMANDS } from "../commands/stock-commands";
import { WORKTREE_COMMANDS } from "../commands/worktree-new.web";
import { WINDOW_COMMANDS } from "../commands/window.web";
import { DEFAULT_KEYS } from "../keymap/default-keys";
import { allBindings, buildKeymap, type Binding, type Keymap } from "../keymap/effective";
import { readKeyFile, type KeyFile } from "../keymap/keyfile";
import { setEvilLabelKeymap } from "../shortcut-labels.web";

export const EVIL_COMMAND_DEFINITIONS = [
  ...MODE_COMMANDS,
  ...HELP_COMMANDS,
  ...REGION_COMMANDS,
  ...SCROLL_COMMANDS,
  ...STOCK_COMMANDS,
  ...WORKTREE_COMMANDS,
  ...PICKER_COMMANDS,
  ...INSERT_AGENT_ID_COMMANDS,
  ...STARTER_COMMANDS,
  ...SPEECH_COMMANDS,
  ...KEYMAP_FILE_COMMANDS,
  ...HINT_COMMANDS,
  ...LIST_COMMANDS,
  ...DIALOG_COMMANDS,
  ...ATTENTION_COMMANDS,
  ...PERMISSION_COMMANDS,
  ...PAGE_ACTION_COMMANDS,
  ...CONTEXT_ACTION_COMMANDS,
  ...SIDEBAR_ACTION_COMMANDS,
  ...RECENT_COMMANDS,
  ...WINDOW_COMMANDS,
];

interface EvilRuntime {
  registry: CommandRegistry;
  keymap: Keymap;
  bindings: readonly Binding[];
}

let runtime: EvilRuntime | null = null;
let registryCache: CommandRegistry | null = null;
let baseKeys: KeyFile | null = null;

function evilRegistry(): CommandRegistry {
  registryCache ??= createCommandRegistry(EVIL_COMMAND_DEFINITIONS);
  return registryCache;
}

/**
 * The keymap with the user's file over the built-in one (null: built-in alone). Throws a
 * KeymapError when the user's file is wrong; a broken built-in keymap is a bug and throws too.
 * Nothing changes until setEvilKeymap puts the result in force.
 */
export function buildEvilKeymap(user: KeyFile | null): Keymap {
  baseKeys ??= readKeyFile(DEFAULT_KEYS);
  return buildKeymap({ base: baseKeys, user, commands: evilRegistry().ids() });
}

/** Puts a keymap in force; dispatch, which-key and help read it from the next key on. */
export function setEvilKeymap(keymap: Keymap): void {
  runtime = { registry: evilRegistry(), keymap, bindings: allBindings(keymap) };
  setEvilLabelKeymap(keymap);
}

/** The registry and the keymap in force. Read it at use time: the user's file can replace it. */
export function getEvilRuntime(): EvilRuntime {
  if (!runtime) {
    setEvilKeymap(buildEvilKeymap(null));
  }
  if (!runtime) {
    throw new Error("evil runtime did not build");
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
