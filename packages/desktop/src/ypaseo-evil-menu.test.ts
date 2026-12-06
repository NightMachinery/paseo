import { beforeEach, describe, expect, it, vi } from "vitest";

type Listener = (...args: unknown[]) => void;

const electron = vi.hoisted(() => {
  const win = { minimize: vi.fn() };
  const appListeners = new Map<string, Listener[]>();
  return {
    win,
    focused: { current: win as typeof win | null },
    appListeners,
    app: {
      on: vi.fn((event: string, listener: Listener) => {
        appListeners.set(event, [...(appListeners.get(event) ?? []), listener]);
      }),
    },
  };
});

vi.mock("electron", () => ({
  app: electron.app,
  BrowserWindow: {
    getFocusedWindow: () => electron.focused.current,
    getAllWindows: () => [electron.win],
  },
}));

import {
  attachEvilMenu,
  createEvilMenuCommandHandlers,
  EVIL_MENU_KEYS_COMMAND,
  EVIL_MINIMIZE_COMMAND,
  isEvilMenuKeysOn,
  ypaseoMinimizeMenuItem,
} from "./ypaseo-evil-menu";

const rebuild = vi.fn();
attachEvilMenu(rebuild);

function setModalKeys(args?: Record<string, unknown>) {
  createEvilMenuCommandHandlers()[EVIL_MENU_KEYS_COMMAND](args);
}

describe("ypaseo evil menu", () => {
  beforeEach(() => {
    setModalKeys({ on: false });
    electron.win.minimize.mockClear();
    rebuild.mockClear();
  });

  it("keeps Minimize and its Cmd+M as stock while modal keys are off", () => {
    const item = ypaseoMinimizeMenuItem();
    expect(item).toMatchObject({
      id: "ypaseo-minimize",
      label: "Minimize",
      accelerator: "CmdOrCtrl+M",
    });
    expect(item.enabled).not.toBe(false);
    // No role: on macOS Electron applies only the label and accelerator of an item with a role.
    expect(item.role).toBeUndefined();
  });

  it("builds Minimize with no accelerator at all while modal keys are on", () => {
    setModalKeys({ on: true });
    expect(isEvilMenuKeysOn()).toBe(true);
    const item = ypaseoMinimizeMenuItem();
    expect(item.label).toBe("Minimize");
    expect(item).not.toHaveProperty("accelerator");
    expect(item.role).toBeUndefined();
    setModalKeys({ on: false });
    expect(ypaseoMinimizeMenuItem().accelerator).toBe("CmdOrCtrl+M");
  });

  it("rebuilds the menu when modal keys turn on or off, and only then", () => {
    setModalKeys({ on: true });
    expect(rebuild).toHaveBeenCalledTimes(1);
    setModalKeys({ on: true });
    expect(rebuild).toHaveBeenCalledTimes(1);
    setModalKeys({ on: false });
    expect(rebuild).toHaveBeenCalledTimes(2);
  });

  it("counts a main window that starts loading as modal keys off until its renderer says on", () => {
    const listeners = new Map<string, Listener>();
    const win = {
      webContents: { on: (event: string, listener: Listener) => listeners.set(event, listener) },
    };
    for (const created of electron.appListeners.get("browser-window-created") ?? []) {
      created({}, win);
    }
    setModalKeys({ on: true });
    rebuild.mockClear();
    listeners.get("did-start-loading")?.();
    expect(isEvilMenuKeysOn()).toBe(false);
    expect(rebuild).toHaveBeenCalledTimes(1);
    expect(ypaseoMinimizeMenuItem().accelerator).toBe("CmdOrCtrl+M");
  });

  it("minimizes the window the menu names, or the focused one, when clicked", () => {
    const click = ypaseoMinimizeMenuItem().click as (item: unknown, win: unknown) => void;
    const named = { minimize: vi.fn() };
    click({}, named);
    expect(named.minimize).toHaveBeenCalledTimes(1);
    click({}, undefined);
    expect(electron.win.minimize).toHaveBeenCalledTimes(1);
  });

  it("reads anything but on: true as off", () => {
    setModalKeys({ on: "yes" });
    expect(isEvilMenuKeysOn()).toBe(false);
    setModalKeys();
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
