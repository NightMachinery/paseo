// YPaseo fork: see YPASEO.md. Native builds have no user keymap file (evil is web and desktop only),
// so the source always answers "no file". user-file.web.ts is the web and desktop source.
import type { UserKeymapSource } from "./user-keys";

export const NO_KEYMAP_FILE: UserKeymapSource = {
  available: false,
  read: async () => null,
  onChange: () => () => undefined,
  open: async () => undefined,
};

export function getUserKeymapSource(): UserKeymapSource {
  return NO_KEYMAP_FILE;
}
