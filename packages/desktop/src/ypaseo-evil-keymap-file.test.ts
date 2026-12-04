import { mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: vi.fn(() => "/tmp"), once: vi.fn() },
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
  shell: { openPath: vi.fn(), showItemInFolder: vi.fn() },
}));

import {
  createEvilKeymapFileCommandHandlers,
  createKeymapFileService,
  ensureKeymapFile,
  KEYMAP_FILE_CHANGED_EVENT,
  KEYMAP_FILE_OPEN_COMMAND_NAME,
  KEYMAP_FILE_READ_COMMAND_NAME,
  openKeymapFile,
  parseKeymapFileArgs,
  readKeymapFile,
  resolveKeymapFilePath,
  watchDirectory,
  watchKeymapFile,
  type KeymapFileService,
  type KeymapFileWatcher,
  type WatchDirectory,
} from "./ypaseo-evil-keymap-file";
import { EVIL_MENU_KEYS_COMMAND, EVIL_MINIMIZE_COMMAND } from "./ypaseo-evil-menu";

const STARTER = '; starter\n{\n ;; :normal {"SPC b p" :workspace-pin}\n}\n';
/** Longer than the debounce plus macOS FSEvents latency. */
const QUIET_MS = 600;
const EVENT_TIMEOUT_MS = 3000;

let directory: string;
let filePath: string;
const watchers: KeymapFileWatcher[] = [];
const services: KeymapFileService[] = [];

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "ypaseo-evil-keymap-"));
  filePath = path.join(directory, "ypaseo", "keys.edn");
});

afterEach(async () => {
  for (const watcher of watchers.splice(0)) watcher.close();
  for (const service of services.splice(0)) service.stop();
  await rm(directory, { recursive: true, force: true });
});

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function changeCounter() {
  let count = 0;
  const waiters: (() => void)[] = [];
  return {
    onChange: () => {
      count += 1;
      for (const resolve of waiters.splice(0)) resolve();
    },
    get count() {
      return count;
    },
    next(): Promise<void> {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("no change event")), EVENT_TIMEOUT_MS);
        waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
  };
}

/** A watcher on an existing file, after the creation events have settled. */
async function startWatching(counter: ReturnType<typeof changeCounter>) {
  await ensureKeymapFile(filePath, STARTER);
  await delay(QUIET_MS);
  const watcher = watchKeymapFile({ filePath, onChange: counter.onChange });
  watchers.push(watcher);
  await delay(100);
  return watcher;
}

describe("resolveKeymapFilePath", () => {
  it("uses ~/.config/ypaseo/keys.edn by default", () => {
    expect(resolveKeymapFilePath({}, "/home/example")).toBe(
      "/home/example/.config/ypaseo/keys.edn",
    );
  });

  it("follows an absolute XDG_CONFIG_HOME and ignores a relative one", () => {
    expect(resolveKeymapFilePath({ XDG_CONFIG_HOME: "/xdg" }, "/home/example")).toBe(
      "/xdg/ypaseo/keys.edn",
    );
    expect(resolveKeymapFilePath({ XDG_CONFIG_HOME: "rel" }, "/home/example")).toBe(
      "/home/example/.config/ypaseo/keys.edn",
    );
  });

  it("prefers the absolute override variable", () => {
    expect(
      resolveKeymapFilePath(
        { YPASEO_EVIL_KEYS_FILE: "/tmp/test/keys.edn", XDG_CONFIG_HOME: "/xdg" },
        "/home/example",
      ),
    ).toBe("/tmp/test/keys.edn");
    expect(resolveKeymapFilePath({ YPASEO_EVIL_KEYS_FILE: "keys.edn" }, "/home/example")).toBe(
      "/home/example/.config/ypaseo/keys.edn",
    );
  });
});

describe("parseKeymapFileArgs", () => {
  it.each([
    ["no arguments", undefined],
    ["no starter", {}],
    ["a number", { starter: 1 }],
    ["a blank starter", { starter: "  \n" }],
    ["an oversized starter", { starter: `;${"x".repeat(70 * 1024)}` }],
  ])("rejects %s", (_label, args) => {
    expect(() => parseKeymapFileArgs(args)).toThrow(/starter/);
  });
});

describe("reading the keymap file", () => {
  it("creates the directory and the starter once", async () => {
    expect(await readKeymapFile(filePath, STARTER)).toEqual({ path: filePath, text: STARTER });
    const firstWrite = (await stat(filePath)).mtimeMs;
    await delay(20);
    expect(await readKeymapFile(filePath, "; another starter\n{}\n")).toEqual({
      path: filePath,
      text: STARTER,
    });
    expect((await stat(filePath)).mtimeMs).toBe(firstWrite);
  });

  it("never touches an existing file, even an empty one", async () => {
    await ensureKeymapFile(filePath, STARTER);
    await writeFile(filePath, "");
    expect((await readKeymapFile(filePath, STARTER)).text).toBe("");
    await writeFile(filePath, '{:normal {"g s" nil}}');
    expect((await readKeymapFile(filePath, STARTER)).text).toBe('{:normal {"g s" nil}}');
  });

  it("reads the file again after an edit", async () => {
    await readKeymapFile(filePath, STARTER);
    await writeFile(filePath, '{:normal {"SPC b p" :workspace-pin}}\n');
    expect((await readKeymapFile(filePath, STARTER)).text).toBe(
      '{:normal {"SPC b p" :workspace-pin}}\n',
    );
  });

  it("reports a path that is a directory", async () => {
    await ensureKeymapFile(path.join(filePath, "inner"), STARTER);
    await expect(readKeymapFile(filePath, STARTER)).rejects.toThrow();
  });
});

describe("opening the keymap file", () => {
  it("creates the starter first, then opens the path", async () => {
    const opened: string[] = [];
    await openKeymapFile(filePath, STARTER, {
      platform: "linux",
      openPath: async (target) => {
        opened.push(target);
      },
      spawnDetached: async () => {
        throw new Error("not expected");
      },
    });
    expect(opened).toEqual([filePath]);
    expect(await readFile(filePath, "utf8")).toBe(STARTER);
  });

  it("falls back to the default text editor on macOS when no app handles the file", async () => {
    const spawned: { command: string; args: readonly string[] }[] = [];
    await openKeymapFile(filePath, STARTER, {
      platform: "darwin",
      openPath: async () => {
        throw new Error("No application knows how to open keys.edn");
      },
      spawnDetached: async (input) => {
        spawned.push(input);
      },
    });
    expect(spawned).toEqual([{ command: "/usr/bin/open", args: ["-t", filePath] }]);
  });

  it("reports the failure elsewhere", async () => {
    await expect(
      openKeymapFile(filePath, STARTER, {
        platform: "linux",
        openPath: async () => {
          throw new Error("no handler");
        },
        spawnDetached: async () => {},
      }),
    ).rejects.toThrow("no handler");
  });
});

describe("watching the keymap file", () => {
  it("reports an in-place write once", async () => {
    const counter = changeCounter();
    await startWatching(counter);
    const changed = counter.next();
    await writeFile(filePath, "{}\n");
    await changed;
    await delay(QUIET_MS);
    expect(counter.count).toBe(1);
  });

  it("reports an editor's rename-replace and keeps watching afterwards", async () => {
    const counter = changeCounter();
    await startWatching(counter);
    const temporary = path.join(path.dirname(filePath), ".keys.edn.tmp");

    let changed = counter.next();
    await writeFile(temporary, '{:normal {"g s" nil}}\n');
    await rename(temporary, filePath);
    await changed;
    await delay(QUIET_MS);
    const afterFirst = counter.count;
    expect(afterFirst).toBeGreaterThanOrEqual(1);

    changed = counter.next();
    await writeFile(filePath, "{}\n");
    await changed;
    expect(counter.count).toBeGreaterThan(afterFirst);
  });

  it("survives the file being deleted and created again", async () => {
    const counter = changeCounter();
    await startWatching(counter);
    let changed = counter.next();
    await rm(filePath);
    await changed;
    await delay(QUIET_MS);

    changed = counter.next();
    await writeFile(filePath, "{}\n");
    await changed;
  });

  it("ignores sibling files", async () => {
    const counter = changeCounter();
    await startWatching(counter);
    await writeFile(path.join(path.dirname(filePath), "other.edn"), "{}\n");
    await writeFile(path.join(path.dirname(filePath), "keys.edn~"), "{}\n");
    await delay(QUIET_MS);
    expect(counter.count).toBe(0);
  });

  it("sends nothing after close", async () => {
    const counter = changeCounter();
    const watcher = await startWatching(counter);
    watcher.close();
    expect(watcher.closed).toBe(true);
    await writeFile(filePath, "{}\n");
    await delay(QUIET_MS);
    expect(counter.count).toBe(0);
  });
});

describe("the keymap file service", () => {
  it("starts one watcher on first read and broadcasts changes until stopped", async () => {
    const counter = changeCounter();
    let watchCalls = 0;
    const watch: WatchDirectory = (dir, listener) => {
      watchCalls += 1;
      return watchDirectory(dir, listener);
    };
    const service = createKeymapFileService({ filePath, broadcast: counter.onChange, watch });
    services.push(service);

    expect(await service.read({ starter: STARTER })).toEqual({ path: filePath, text: STARTER });
    await service.read({ starter: STARTER });
    expect(watchCalls).toBe(1);
    await delay(QUIET_MS);
    const settled = counter.count;

    const changed = counter.next();
    await writeFile(filePath, "{}\n");
    await changed;
    expect(counter.count).toBeGreaterThan(settled);

    service.stop();
    const stoppedAt = counter.count;
    await writeFile(filePath, "{:normal {}}\n");
    await delay(QUIET_MS);
    expect(counter.count).toBe(stoppedAt);
  });

  it("rejects a read without starter text and creates nothing", async () => {
    const service = createKeymapFileService({ filePath, broadcast: () => {} });
    services.push(service);
    await expect(service.read({})).rejects.toThrow(/starter/);
    await expect(stat(filePath)).rejects.toThrow();
  });
});

describe("desktop command registration", () => {
  it("registers the read and open commands, and the menu's, under fork-only names", () => {
    expect(Object.keys(createEvilKeymapFileCommandHandlers())).toEqual([
      KEYMAP_FILE_READ_COMMAND_NAME,
      KEYMAP_FILE_OPEN_COMMAND_NAME,
      EVIL_MENU_KEYS_COMMAND,
      EVIL_MINIMIZE_COMMAND,
    ]);
    expect(KEYMAP_FILE_READ_COMMAND_NAME).toBe("ypaseo_evil_keymap_read");
    expect(KEYMAP_FILE_OPEN_COMMAND_NAME).toBe("ypaseo_evil_keymap_open");
    expect(KEYMAP_FILE_CHANGED_EVENT).toBe("ypaseo-evil-keymap-changed");
  });
});
