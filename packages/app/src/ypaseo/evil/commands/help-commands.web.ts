// YPaseo fork: see YPASEO.md. The help commands: the cheatsheet, every binding, describe key
// and describe command (engine/help.web.ts opens the views; SPC h f picks with the M-x palette).
import { openBindings, openCheatsheet, openDescribeKey } from "../engine/help.web";
import { openPalette } from "../engine/palette.web";
import type { EvilCommandDefinition } from "./registry";

export const HELP_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "cheatsheet",
    label: "Keyboard cheatsheet",
    description: "The keys worth learning first, by task, as they are bound now.",
    aliases: ["help", "keys", "shortcuts"],
    run: () => {
      openCheatsheet();
      return true;
    },
  },
  {
    id: "bindings",
    label: "Every key",
    description:
      "Every binding, the maps that apply here first, grouped by prefix, with a filter. Marks what your keys.edn changed.",
    aliases: ["help", "bindings", "keymap", "describe bindings"],
    run: () => {
      openBindings();
      return true;
    },
  },
  {
    id: "describe-key",
    label: "Describe a key",
    description: "Reads one key sequence without running it and says what it runs here.",
    aliases: ["help", "what does this key do"],
    run: () => {
      openDescribeKey();
      return true;
    },
  },
  {
    id: "describe-command",
    label: "Describe a command",
    description: "Pick a command by name, then see its keys, what it needs and its aliases.",
    aliases: ["help", "describe function"],
    run: () => {
      openPalette({ purpose: "describe", count: null });
      return true;
    },
  },
];
