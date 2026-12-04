// YPaseo fork: see YPASEO.md. Where the user's keymap file comes from on the web. In the desktop
// app, Electron main reads ~/.config/ypaseo/keys.edn (creating it from the starter), opens it and
// reports changes (packages/desktop/src/ypaseo-evil-keymap-file.ts). In a plain browser there is no
// file: only the built-in keys apply.
import { getDesktopHost } from "@/desktop/host";
import { STARTER_KEYS } from "./starter-keys";
import type { UserKeymapFile, UserKeymapSource } from "./user-keys";

export const KEYMAP_READ_COMMAND = "ypaseo_evil_keymap_read";
export const KEYMAP_OPEN_COMMAND = "ypaseo_evil_keymap_open";
export const KEYMAP_CHANGED_EVENT = "ypaseo-evil-keymap-changed";

export const NO_KEYMAP_FILE: UserKeymapSource = {
  available: false,
  read: async () => null,
  onChange: () => () => undefined,
  open: async () => undefined,
};

function asKeymapFile(value: unknown): UserKeymapFile {
  if (
    typeof value === "object" &&
    value !== null &&
    "path" in value &&
    "text" in value &&
    typeof value.path === "string" &&
    typeof value.text === "string"
  ) {
    return { path: value.path, text: value.text };
  }
  throw new Error("the desktop app sent no file");
}

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

function desktopSource(invoke: Invoke): UserKeymapSource {
  return {
    available: true,
    async read() {
      return asKeymapFile(await invoke(KEYMAP_READ_COMMAND, { starter: STARTER_KEYS }));
    },
    onChange(callback) {
      const subscription = getDesktopHost()?.events?.on?.(KEYMAP_CHANGED_EVENT, () => callback());
      return () => {
        if (typeof subscription === "function") {
          subscription();
        } else {
          void subscription?.then((dispose) => dispose());
        }
      };
    },
    async open() {
      await invoke(KEYMAP_OPEN_COMMAND, { starter: STARTER_KEYS });
    },
  };
}

/** The desktop app's file when the desktop bridge is there, else no file. */
export function getUserKeymapSource(): UserKeymapSource {
  const invoke = getDesktopHost()?.invoke;
  return typeof invoke === "function" ? desktopSource(invoke) : NO_KEYMAP_FILE;
}
