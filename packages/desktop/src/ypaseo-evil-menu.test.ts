import { beforeEach, describe, expect, it, vi } from "vitest";

const electron = vi.hoisted(() => {
  const item = { enabled: true };
  const win = { minimize: vi.fn() };
  return {
    item,
    win,
    getMenuItemById: vi.fn((id: string) => (id === "ypaseo-minimize" ? item : null)),
    focused: { current: win as typeof win | null },
  };
});

vi.mock("electron", () => ({
  Menu: { getApplicationMenu: () => ({ getMenuItemById: electron.getMenuItemById }) },
  BrowserWindow: {
    getFocusedWindow: () => electron.focused.current,
    getAllWindows: () => [electron.win],
  },
}));

import {
  createEvilMenuCommandHandlers,
  EVIL_MENU_KEYS_COMMAND,
  EVIL_MINIMIZE_COMMAND,
  isEvilMenuKeysOn,
  ypaseoMinimizeMenuItem,
} from "./ypaseo-evil-menu";

describe("ypaseo evil menu", () => {
  beforeEach(() => {
    electron.item.enabled = true;
    electron.win.minimize.mockClear();
    createEvilMenuCommandHandlers()[EVIL_MENU_KEYS_COMMAND]({ on: false });
  });

  it("keeps Minimize (and its Cmd+M) as stock while modal keys are off", () => {
    expect(ypaseoMinimizeMenuItem()).toEqual({
      role: "minimize",
      id: "ypaseo-minimize",
      enabled: true,
    });
  });

  it("disables Minimize while modal keys are on, in the live menu and in a rebuilt one", () => {
    createEvilMenuCommandHandlers()[EVIL_MENU_KEYS_COMMAND]({ on: true });
    expect(isEvilMenuKeysOn()).toBe(true);
    expect(electron.item.enabled).toBe(false);
    expect(ypaseoMinimizeMenuItem().enabled).toBe(false);
    createEvilMenuCommandHandlers()[EVIL_MENU_KEYS_COMMAND]({ on: false });
    expect(electron.item.enabled).toBe(true);
  });

  it("reads anything but on: true as off", () => {
    createEvilMenuCommandHandlers()[EVIL_MENU_KEYS_COMMAND]({ on: "yes" });
    expect(isEvilMenuKeysOn()).toBe(false);
    createEvilMenuCommandHandlers()[EVIL_MENU_KEYS_COMMAND]();
    expect(isEvilMenuKeysOn()).toBe(false);
  });

  it("minimizes the focused window, or the first one", () => {
    expect(createEvilMenuCommandHandlers()[EVIL_MINIMIZE_COMMAND]()).toBe(true);
    expect(electron.win.minimize).toHaveBeenCalledTimes(1);
    electron.focused.current = null;
    createEvilMenuCommandHandlers()[EVIL_MINIMIZE_COMMAND]();
    expect(electron.win.minimize).toHaveBeenCalledTimes(2);
    electron.focused.current = electron.win;
  });
});
