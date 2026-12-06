// YPaseo fork: see YPASEO.md. The application menu's part in the modal key layer (evil). While
// modal keys are on, Cmd+M goes to the page (evil binds it to "newer place"), so the application
// menu holds no Cmd+M at all: the Window menu's Minimize item is rebuilt without an accelerator,
// and macOS, finding no key equivalent, hands the key to the page. A disabled item that keeps its
// accelerator is not enough: in the installed app Cmd+M still did not reach the page. The item has
// no role, because on macOS Electron applies only the label and accelerator of an item with a role.
// With modal keys off, Minimize gets CmdOrCtrl+M back and works as stock. Evil's `SPC w m`
// minimizes through EVIL_MINIMIZE_COMMAND, and the renderer reports the modal-key state through
// EVIL_MENU_KEYS_COMMAND when evil starts (also after a reload) and when it turns on or off.
import { app, BrowserWindow } from "electron";
import type { DesktopCommandHandler } from "./settings/desktop-settings-commands.js";

export const EVIL_MENU_KEYS_COMMAND = "ypaseo_evil_menu_keys";
export const EVIL_MINIMIZE_COMMAND = "ypaseo_evil_minimize";
export const MINIMIZE_MENU_ITEM_ID = "ypaseo-minimize";
export const MINIMIZE_ACCELERATOR = "CmdOrCtrl+M";

let modalKeysOn = false;
let rebuildMenu: (() => void) | null = null;

function windowToMinimize(): Electron.BaseWindow | undefined {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
}

/** The Window menu's Minimize item; features/menu.ts puts it where `{ role: "minimize" }` was.
 * Cmd+M only while modal keys are off. */
export function ypaseoMinimizeMenuItem(): Electron.MenuItemConstructorOptions {
  return {
    id: MINIMIZE_MENU_ITEM_ID,
    label: "Minimize",
    ...(modalKeysOn ? {} : { accelerator: MINIMIZE_ACCELERATOR }),
    click: (_item, win) => {
      (win ?? windowToMinimize())?.minimize();
    },
  };
}

/**
 * Called once by features/menu.ts with its menu rebuild. A modal-key change then rebuilds the
 * menu, and a main window that navigates to a new document (a reload, Cmd+R; not an iframe load
 * or an in-page route change) counts as modal keys off until
 * its renderer says otherwise, so a reload with modal keys turned off gives Cmd+M back.
 */
export function attachEvilMenu(rebuild: () => void): void {
  rebuildMenu = rebuild;
  app.on("browser-window-created", (_event, win) => {
    win.webContents.on("did-navigate", () => setEvilMenuKeys(false));
  });
}

/** Records whether modal keys are on and rebuilds the menu when that changes. */
export function setEvilMenuKeys(on: boolean): void {
  if (on === modalKeysOn) {
    return;
  }
  modalKeysOn = on;
  rebuildMenu?.();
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
