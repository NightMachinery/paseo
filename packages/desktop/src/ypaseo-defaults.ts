// YPaseo fork: see YPASEO.md (defaults file). What an installer sets for somebody else before the
// first start, from ~/.config/ypaseo/defaults.json. Each is only a default: what the user chooses in
// the app wins. Without the file nothing changes.
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const CONFIG_DIRECTORY_NAME = "ypaseo";
const DEFAULTS_FILE_NAME = "defaults.json";
/** The preload hands the rest of this argument to the app. */
const DEFAULTS_ARGUMENT = "--ypaseo-defaults=";

export interface YpaseoDefaults {
  modalKeys?: boolean;
  setupDone?: boolean;
}

// Checked by hand: the main process reads this before its first window, and zod would be loaded for
// two booleans.
function parseDefaults(value: unknown): YpaseoDefaults {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("Expected an object");
  }
  const defaults: YpaseoDefaults = {};
  for (const key of ["modalKeys", "setupDone"] as const) {
    const setting: unknown = Reflect.get(value, key);
    if (setting === undefined) continue;
    if (typeof setting !== "boolean") throw new TypeError(`${key} must be true or false`);
    defaults[key] = setting;
  }
  return defaults;
}

/** A file of YPaseo's own, in `$XDG_CONFIG_HOME/ypaseo` or else `~/.config/ypaseo`. */
export function resolveConfigFilePath(
  fileName: string,
  env: NodeJS.ProcessEnv = process.env,
  homeDirectory: string = os.homedir(),
): string {
  const xdgConfigHome = env.XDG_CONFIG_HOME?.trim();
  const configHome =
    xdgConfigHome && path.isAbsolute(xdgConfigHome)
      ? xdgConfigHome
      : path.join(homeDirectory, ".config");
  return path.join(configHome, CONFIG_DIRECTORY_NAME, fileName);
}

export function readDefaults(
  filePath: string,
  warn: (message: string, error: unknown) => void,
): YpaseoDefaults {
  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") warn(`Cannot read ${filePath}`, error);
    return {};
  }
  try {
    return parseDefaults(JSON.parse(text));
  } catch (error) {
    warn(`${filePath} is not a valid defaults file, so it is ignored`, error);
    return {};
  }
}

/** Read for each new window, so a changed file needs no restart of the whole app. */
export function defaultsArgument(warn: (message: string, error: unknown) => void): string {
  const defaults = readDefaults(resolveConfigFilePath(DEFAULTS_FILE_NAME), warn);
  return DEFAULTS_ARGUMENT + encodeURIComponent(JSON.stringify(defaults));
}
