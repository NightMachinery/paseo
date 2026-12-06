// YPaseo fork: see YPASEO.md. The desktop window's part in evil. While modal keys are on, the
// desktop app's menu holds no Cmd+M (packages/desktop/src/ypaseo-evil-menu.ts rebuilds Window >
// Minimize without it), so Cmd+M reaches the page, where evil binds it to "newer place"; `SPC w m`
// minimizes instead. Evil reports on when it starts (also after a reload) and off when it stops.
// In a plain browser there is no window to minimize and no menu to tell.

import { getDesktopHost } from "@/desktop/host";
import type { EvilCommandDefinition } from "./registry";

const MENU_KEYS_COMMAND = "ypaseo_evil_menu_keys";
const MINIMIZE_COMMAND = "ypaseo_evil_minimize";

export const WINDOW_TEXT = { desktopOnly: "the desktop app" } as const;

function desktopInvoke(command: string, args?: Record<string, unknown>): boolean {
  const invoke = getDesktopHost()?.invoke;
  if (typeof invoke !== "function") {
    return false;
  }
  // An older desktop build without the command rejects; the menu then keeps Cmd+M, as stock.
  void Promise.resolve(invoke(command, args)).catch(() => undefined);
  return true;
}

function hasDesktopWindow(): boolean {
  return typeof getDesktopHost()?.invoke === "function";
}

/** Tells the desktop menu that modal keys are on; the returned function says they are off. */
export function attachEvilMenuKeys(): () => void {
  desktopInvoke(MENU_KEYS_COMMAND, { on: true });
  return () => {
    desktopInvoke(MENU_KEYS_COMMAND, { on: false });
  };
}

export const WINDOW_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "window-minimize",
    label: "Minimize the window",
    description: "Minimize the app window to the Dock (Cmd+M does this while modal keys are off)",
    aliases: ["minimise", "hide window", "dock"],
    when: hasDesktopWindow,
    need: WINDOW_TEXT.desktopOnly,
    run: () => desktopInvoke(MINIMIZE_COMMAND),
  },
];
