import { beforeEach, describe, expect, it, vi } from "vitest";

interface DesktopStub {
  invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  events?: { on?: (event: string, handler: (payload: unknown) => void) => Promise<() => void> };
}

const desktop = vi.hoisted(() => {
  const state: { host: DesktopStub | null } = { host: null };
  return state;
});

vi.mock("@/desktop/host", () => ({ getDesktopHost: () => desktop.host }));

import { STARTER_KEYS } from "./starter-keys";
import {
  getUserKeymapSource,
  KEYMAP_CHANGED_EVENT,
  KEYMAP_OPEN_COMMAND,
  KEYMAP_READ_COMMAND,
} from "./user-file.web";

describe("the web keymap source", () => {
  beforeEach(() => {
    desktop.host = null;
  });

  it("has no file in a plain browser", async () => {
    const source = getUserKeymapSource();
    expect(source.available).toBe(false);
    expect(await source.read()).toBeNull();
  });

  it("reads and opens through the desktop commands, passing the starter", async () => {
    const calls: [string, Record<string, unknown> | undefined][] = [];
    desktop.host = {
      invoke: async (command, args) => {
        calls.push([command, args]);
        return command === KEYMAP_READ_COMMAND ? { path: "/k/keys.edn", text: "{}" } : undefined;
      },
    };
    const source = getUserKeymapSource();
    expect(source.available).toBe(true);
    expect(await source.read()).toEqual({ path: "/k/keys.edn", text: "{}" });
    await source.open();
    expect(calls).toEqual([
      [KEYMAP_READ_COMMAND, { starter: STARTER_KEYS }],
      [KEYMAP_OPEN_COMMAND, { starter: STARTER_KEYS }],
    ]);
  });

  it("rejects an answer that is not a file", async () => {
    desktop.host = { invoke: async () => null };
    await expect(getUserKeymapSource().read()).rejects.toThrow(/no file/);
  });

  it("subscribes to the change event and unsubscribes", async () => {
    const handlers = new Map<string, (payload: unknown) => void>();
    const disposed: string[] = [];
    desktop.host = {
      invoke: async () => undefined,
      events: {
        on: async (event, handler) => {
          handlers.set(event, handler);
          return () => disposed.push(event);
        },
      },
    };
    const changes: number[] = [];
    const stop = getUserKeymapSource().onChange(() => changes.push(1));
    await Promise.resolve();
    handlers.get(KEYMAP_CHANGED_EVENT)?.({ path: "/k/keys.edn" });
    expect(changes).toEqual([1]);
    stop();
    await Promise.resolve();
    await Promise.resolve();
    expect(disposed).toEqual([KEYMAP_CHANGED_EVENT]);
  });
});
