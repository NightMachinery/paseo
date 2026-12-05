// YPaseo fork: see YPASEO.md. The application menu's part in the modal key layer (evil). While
// modal keys are on, Cmd+M goes to the page (evil binds it to "newer place"), so the Window menu's
// Minimize item is disabled: macOS then passes the key on instead of minimizing, the same way
// features/menu.ts frees the zoom keys while a shortcut is captured. The item is built without a
// role, like those zoom items: on macOS Electron applies only the label and accelerator of an item
// with a role (docs/tutorial/menus.md), so `enabled: false` on `role: "minimize"` did nothing and
// Cmd+M went on minimizing.
// With modal keys off, Minimize and its Cmd+M work as stock. Evil's `SPC w m` minimizes through
// EVIL_MINIMIZE_COMMAND, and the renderer reports the modal-key state through
// EVIL_MENU_KEYS_COMMAND when evil turns on or off.
import { BrowserWindow, Menu } from "electron";
import type { DesktopCommandHandler } from "./settings/desktop-settings-commands.js";

export const EVIL_MENU_KEYS_COMMAND = "ypaseo_evil_menu_keys";
export const EVIL_MINIMIZE_COMMAND = "ypaseo_evil_minimize";
export const MINIMIZE_MENU_ITEM_ID = "ypaseo-minimize";

let modalKeysOn = false;

function windowToMinimize(): Electron.BaseWindow | undefined {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
}

/** The Window menu's Minimize item; features/menu.ts puts it where `{ role: "minimize" }` was. */
export function ypaseoMinimizeMenuItem(): Electron.MenuItemConstructorOptions {
  return {
    id: MINIMIZE_MENU_ITEM_ID,
    label: "Minimize",
    accelerator: "CmdOrCtrl+M",
    enabled: !modalKeysOn,
    click: (_item, win) => {
      (win ?? windowToMinimize())?.minimize();
    },
  };
}

/** Records whether modal keys are on and updates the menu in place. */
export function setEvilMenuKeys(on: boolean): void {
  modalKeysOn = on;
  const item = Menu.getApplicationMenu()?.getMenuItemById(MINIMIZE_MENU_ITEM_ID);
  if (item) {
    item.enabled = !on;
  }
}

export function isEvilMenuKeysOn(): boolean {
  return modalKeysOn;
}

function parseOn(args: Record<string, unknown> | undefined): boolean {
  return args?.on === true;
}

export function createEvilMenuCommandHandlers(): Record<string, DesktopCommandHandler> {
  return {
    [EVIL_MENU_KEYS_COMMAND]: (args) => {
      setEvilMenuKeys(parseOn(args));
      return null;
    },
    [EVIL_MINIMIZE_COMMAND]: () => {
      const win = windowToMinimize();
      win?.minimize();
      return win !== undefined;
    },
  };
}
