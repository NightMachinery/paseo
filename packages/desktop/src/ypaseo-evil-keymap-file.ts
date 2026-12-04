// YPaseo fork: see YPASEO.md. The user keymap file for modal keys (evil): Electron main
// reads it, creates the commented starter when it is missing, opens it in the system's
// editor, and tells every window when it changes. The renderer parses and validates it.
import { watch as nodeWatch } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { app, BrowserWindow } from "electron";
import type { DesktopCommandHandler } from "./settings/desktop-settings-commands.js";
import { createEditorTargetRuntime } from "./features/editor-targets/runtime.js";
import type { EditorTargetRuntime } from "./features/editor-targets/target.js";
import { createEvilMenuCommandHandlers } from "./ypaseo-evil-menu.js";

export const KEYMAP_FILE_READ_COMMAND_NAME = "ypaseo_evil_keymap_read";
export const KEYMAP_FILE_OPEN_COMMAND_NAME = "ypaseo_evil_keymap_open";
/** The renderer subscribes with `paseoDesktop.events.on(KEYMAP_FILE_CHANGED_EVENT, ...)`. */
export const KEYMAP_FILE_CHANGED_EVENT = "ypaseo-evil-keymap-changed";
export const KEYMAP_FILE_PATH_ENV = "YPASEO_EVIL_KEYS_FILE";

const KEYMAP_FILE_NAME = "keys.edn";
const KEYMAP_DIRECTORY_NAME = "ypaseo";
const CHANGE_DEBOUNCE_MS = 150;
/** Guards the IPC channel only; the renderer applies the format's own, smaller limit. */
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_STARTER_BYTES = 64 * 1024;

export interface KeymapFileContents {
  path: string;
  text: string;
}

interface KeymapFileArgs {
  starter: string;
}

/**
 * `$YPASEO_EVIL_KEYS_FILE` when set (tests), else `$XDG_CONFIG_HOME/ypaseo/keys.edn`, else
 * `~/.config/ypaseo/keys.edn`. Not Electron's userData folder: YPaseo shares that with stock
 * Paseo. Relative values are ignored, as the XDG spec asks.
 */
export function resolveKeymapFilePath(
  env: NodeJS.ProcessEnv = process.env,
  homeDirectory: string = os.homedir(),
): string {
  const override = env[KEYMAP_FILE_PATH_ENV]?.trim();
  if (override && path.isAbsolute(override)) return override;
  const xdgConfigHome = env.XDG_CONFIG_HOME?.trim();
  const configHome =
    xdgConfigHome && path.isAbsolute(xdgConfigHome)
      ? xdgConfigHome
      : path.join(homeDirectory, ".config");
  return path.join(configHome, KEYMAP_DIRECTORY_NAME, KEYMAP_FILE_NAME);
}

export function parseKeymapFileArgs(args: unknown): KeymapFileArgs {
  const starter =
    typeof args === "object" && args !== null && "starter" in args ? args.starter : undefined;
  if (typeof starter !== "string" || starter.trim() === "") {
    throw new Error("The keymap file command needs the starter text.");
  }
  if (Buffer.byteLength(starter, "utf8") > MAX_STARTER_BYTES) {
    throw new Error("The keymap starter text is too large.");
  }
  return { starter };
}

function isErrnoCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

/** Writes the starter only when no file exists: an existing file, even an empty one, stays. */
export async function ensureKeymapFile(filePath: string, starter: string): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  try {
    await writeFile(filePath, starter, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    if (!isErrnoCode(error, "EEXIST")) throw error;
  }
}

export async function readKeymapFile(
  filePath: string,
  starter: string,
): Promise<KeymapFileContents> {
  await ensureKeymapFile(filePath, starter);
  const { size } = await stat(filePath);
  if (size > MAX_FILE_BYTES) {
    throw new Error(`${filePath} is larger than 1 MiB.`);
  }
  return { path: filePath, text: await readFile(filePath, "utf8") };
}

/**
 * Opens the file with the system's handler for it. macOS often has no handler for `.edn`,
 * so there it falls back to the default text editor (`open -t`).
 */
export async function openKeymapFile(
  filePath: string,
  starter: string,
  runtime: Pick<EditorTargetRuntime, "openPath" | "spawnDetached" | "platform">,
): Promise<void> {
  await ensureKeymapFile(filePath, starter);
  try {
    await runtime.openPath(filePath);
  } catch (error) {
    if (runtime.platform !== "darwin") throw error;
    await runtime.spawnDetached({ command: "/usr/bin/open", args: ["-t", filePath] });
  }
}

interface DirectoryWatcher {
  close(): void;
  on(event: "error", listener: (error: Error) => void): unknown;
}

/** `fs.watch` on a directory, narrowed to what this module uses so tests can wrap it. */
export type WatchDirectory = (
  directory: string,
  listener: (eventType: string, fileName: string | null) => void,
) => DirectoryWatcher;

export const watchDirectory: WatchDirectory = (directory, listener) =>
  nodeWatch(directory, { persistent: false }, listener);

export interface KeymapFileWatcher {
  close(): void;
  readonly closed: boolean;
}

interface WatchKeymapFileOptions {
  filePath: string;
  onChange: () => void;
  debounceMs?: number;
  watch?: WatchDirectory;
}

/**
 * Watches the file's directory, not the file: editors that save by renaming a temporary
 * file over it replace the inode, which a file watch would lose. Events for other names in
 * the directory are ignored; a burst of events becomes one call after `debounceMs`.
 */
export function watchKeymapFile({
  filePath,
  onChange,
  debounceMs = CHANGE_DEBOUNCE_MS,
  watch = watchDirectory,
}: WatchKeymapFileOptions): KeymapFileWatcher {
  const fileName = path.basename(filePath);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  let watcher: DirectoryWatcher | null = null;

  function schedule() {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (!closed) onChange();
    }, debounceMs);
  }

  function close() {
    closed = true;
    if (timer) clearTimeout(timer);
    timer = null;
    watcher?.close();
    watcher = null;
  }

  watcher = watch(path.dirname(filePath), (_eventType, changedName) => {
    // Some platforms omit the name; then the change may be ours.
    if (changedName === null || changedName === fileName) schedule();
  });
  // The directory itself went away: stop; the next read or open watches again.
  watcher.on("error", close);
  return {
    close,
    get closed() {
      return closed;
    },
  };
}

interface KeymapFileServiceOptions {
  filePath?: string;
  broadcast: () => void;
  runtime?: Pick<EditorTargetRuntime, "openPath" | "spawnDetached" | "platform">;
  watch?: WatchDirectory;
  debounceMs?: number;
}

export interface KeymapFileService {
  read(args: unknown): Promise<KeymapFileContents>;
  open(args: unknown): Promise<void>;
  stop(): void;
}

/** One watcher for the whole app, started by the first read or open and kept until `stop`. */
export function createKeymapFileService(options: KeymapFileServiceOptions): KeymapFileService {
  const filePath = options.filePath ?? resolveKeymapFilePath();
  let watcher: KeymapFileWatcher | null = null;
  let stopped = false;

  function ensureWatcher() {
    if (stopped || (watcher && !watcher.closed)) return;
    watcher = watchKeymapFile({
      filePath,
      onChange: options.broadcast,
      debounceMs: options.debounceMs,
      watch: options.watch,
    });
  }

  return {
    async read(args) {
      const { starter } = parseKeymapFileArgs(args);
      const contents = await readKeymapFile(filePath, starter);
      ensureWatcher();
      return contents;
    },
    async open(args) {
      const { starter } = parseKeymapFileArgs(args);
      await openKeymapFile(filePath, starter, options.runtime ?? createEditorTargetRuntime());
      ensureWatcher();
    },
    stop() {
      stopped = true;
      watcher?.close();
      watcher = null;
    },
  };
}

function broadcastKeymapFileChanged(filePath: string) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(`paseo:event:${KEYMAP_FILE_CHANGED_EVENT}`, { path: filePath });
    }
  }
}

let appService: KeymapFileService | null = null;

/** Created on first use, so building the handler table has no side effects. */
function getAppKeymapFileService(): KeymapFileService {
  if (!appService) {
    const filePath = resolveKeymapFilePath();
    const service = createKeymapFileService({
      filePath,
      broadcast: () => broadcastKeymapFileChanged(filePath),
    });
    app.once("will-quit", () => service.stop());
    appService = service;
  }
  return appService;
}

/** Every desktop command of the modal key layer: the keymap file's, and the menu's
 * (ypaseo-evil-menu.ts), so daemon-manager.ts keeps one spread line for all of evil. */
export function createEvilKeymapFileCommandHandlers(): Record<string, DesktopCommandHandler> {
  return {
    [KEYMAP_FILE_READ_COMMAND_NAME]: (args) => getAppKeymapFileService().read(args),
    [KEYMAP_FILE_OPEN_COMMAND_NAME]: (args) => getAppKeymapFileService().open(args),
    ...createEvilMenuCommandHandlers(),
  };
}
