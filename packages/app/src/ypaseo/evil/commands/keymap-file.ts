// YPaseo fork: see YPASEO.md. The user's keymap file: SPC f e d opens ~/.config/ypaseo/keys.edn in
// the system's editor, SPC h r reads it again (it also reloads on save), SPC h x hides the banner
// listing its problems. In a plain browser there is no file, so the first two report their need.

import { getUserKeymapSource } from "../keymap/user-file";
import {
  hideUserKeysBanner,
  isUserKeysBannerShown,
  USER_KEYS_TEXT,
  useUserKeysStore,
  type UserKeymapSource,
  type UserKeysLoader,
} from "../keymap/user-keys";
import type { EvilCommandDefinition } from "./registry";

let source: UserKeymapSource | null = null;
let loader: UserKeysLoader | null = null;

/** Where the user's file comes from here (the desktop app, or nowhere). */
export function evilKeymapSource(): UserKeymapSource {
  source ??= getUserKeymapSource();
  return source;
}

/**
 * The banner creates the loader (ui/keymap-banner.web.tsx) and hands it over here. It lives there,
 * not here, because it needs the runtime and the controller, which import this module.
 */
export function setEvilUserKeysLoader(next: UserKeysLoader): void {
  loader = next;
}

function hasKeymapFile(): boolean {
  return evilKeymapSource().available;
}

export const KEYMAP_FILE_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "keymap-open",
    label: "Open keys.edn",
    description: "Open your keymap file in the system's editor; saving it applies it",
    aliases: ["keymap", "keybindings", "config", "edit keys"],
    when: hasKeymapFile,
    need: USER_KEYS_TEXT.desktopOnly,
    run: () => {
      if (!loader) return false;
      void loader.open();
      return true;
    },
  },
  {
    id: "keymap-reload",
    label: "Reload keys.edn",
    description: "Read your keymap file again and apply it, or list its problems",
    aliases: ["keymap", "keybindings", "reload keys"],
    when: hasKeymapFile,
    need: USER_KEYS_TEXT.desktopOnly,
    run: () => {
      if (!loader) return false;
      void loader.reload({ announce: true });
      return true;
    },
  },
  {
    id: "keymap-problems-hide",
    label: "Hide the keys.edn problems",
    description: "Hide the banner until the file changes again",
    aliases: ["dismiss", "keymap banner"],
    when: () => isUserKeysBannerShown(useUserKeysStore.getState()),
    need: "keys.edn problems on screen",
    run: hideUserKeysBanner,
  },
];
