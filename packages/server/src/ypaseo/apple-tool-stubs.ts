// YPaseo fork: see YPASEO.md (Apple's developer tools). On a Mac without them, /usr/bin/git, python3,
// make, cc, swift and some 70 more are one stub under many names, and xcrun is another. Starting
// one opens macOS's window that offers to install the tools, and then fails. For the daemon such a
// tool is missing, like any other program that is not installed.
import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { access } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";
import { promisify } from "node:util";

const STUB = "/usr/bin/git";
const XCRUN = "/usr/bin/xcrun";
/** The tools may be installed while the daemon runs. */
const RECHECK_MS = 60_000;

/** Whether the tools are there. Asking this never opens the window. */
async function areToolsInstalled(): Promise<boolean> {
  try {
    const { stdout } = await promisify(execFile)("/usr/bin/xcode-select", ["-p"], {
      timeout: 5_000,
    });
    await access(stdout.trim());
    return true;
  } catch {
    return false;
  }
}

function isStub(file: string): boolean {
  if (!file.startsWith("/usr/bin/")) return false;
  if (file === XCRUN) return true;
  try {
    const [found, stub] = [statSync(file), statSync(STUB)];
    return found.ino === stub.ino && found.dev === stub.dev;
  } catch {
    return false;
  }
}

function findInPath(command: string, pathValue: string): string | null {
  for (const directory of pathValue.split(delimiter)) {
    if (!isAbsolute(directory)) continue;
    const file = join(directory, command);
    try {
      accessSync(file, constants.X_OK);
      if (statSync(file).isFile()) return file;
    } catch {
      // Not in this folder.
    }
  }
  return null;
}

export class AppleStubGuard {
  private missing = false;
  private lookedAt = 0;

  private readonly areInstalled: () => Promise<boolean>;
  private readonly now: () => number;

  // No parameter properties: Node strips the types of this file when a test runs the terminal worker.
  constructor(
    areInstalled: () => Promise<boolean> = areToolsInstalled,
    now: () => number = Date.now,
  ) {
    this.areInstalled = areInstalled;
    this.now = now;
  }

  /** Until this has run, every command counts as installed. */
  async look(): Promise<void> {
    if (process.platform !== "darwin") return;
    this.lookedAt = this.now();
    this.missing = !(await this.areInstalled());
  }

  /**
   * The command to start in place of `command`: the same one, except for a stub on a Mac without
   * the tools. Then it is a path that does not exist, so that the caller gets the ENOENT of a
   * program that is not installed.
   */
  check(command: string, pathValue: string | undefined): string {
    if (!this.missing) return command;
    if (this.now() - this.lookedAt >= RECHECK_MS) void this.look();
    const file = command.includes("/") ? command : findInPath(command, pathValue ?? "");
    return file && isStub(file) ? `${file} (Apple's developer tools are not installed)` : command;
  }
}

let guard = new AppleStubGuard();

/** The daemon awaits this before it starts any program. */
export const lookForAppleTools = (): Promise<void> => guard.look();

export const withoutAppleStub = (command: string, pathValue: string | undefined): string =>
  guard.check(command, pathValue);

/** For tests: whether the tools count as installed. */
export async function setAppleToolsInstalled(installed: boolean): Promise<void> {
  guard = new AppleStubGuard(async () => installed);
  await guard.look();
}
