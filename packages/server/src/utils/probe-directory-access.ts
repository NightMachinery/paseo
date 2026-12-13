import { spawn } from "node:child_process";

import { buildSelfNodeCommand } from "../server/paseo-env.js";

/**
 * Whether a directory answers a read, decided without risking this process.
 *
 * - `reachable`: it opened (or is a directory the platform refuses to open as a
 *   file, which still means the filesystem answered);
 * - `missing`: it does not exist;
 * - `unreachable`: the filesystem answered with another error;
 * - `timeout`: nothing answered in time.
 */
export type DirectoryAccess = "reachable" | "missing" | "unreachable" | "timeout";

export type DirectoryAccessProbe = (targetPath: string) => Promise<DirectoryAccess>;

// Runs in a child process: exit 0 reachable, 3 missing, 4 any other error.
const PROBE_SCRIPT = [
  'const fs = require("node:fs");',
  "try { fs.closeSync(fs.openSync(process.argv[1], 'r')); process.exit(0); }",
  "catch (error) {",
  "  const code = error && error.code;",
  '  if (code === "EISDIR") process.exit(0);',
  '  process.exit(code === "ENOENT" || code === "ENOTDIR" ? 3 : 4);',
  "}",
].join("\n");

/**
 * Open `targetPath` the way `fs.watch` does, but in a child process that is
 * killed after `timeoutMs`.
 *
 * `fs.watch` opens its target synchronously on the main thread, so a directory
 * that never answers (a macOS privacy prompt nobody has seen, a dead network
 * mount, a failing disk) freezes the whole event loop. An in-process async
 * `stat` is no better: it holds one of libuv's four threadpool threads until
 * the read returns, and a few of those starve every other file operation in
 * the daemon. A child process holds nothing here and can be killed.
 */
export async function probeDirectoryAccess(
  targetPath: string,
  options: { timeoutMs: number },
): Promise<DirectoryAccess> {
  const { command, args, env } = buildSelfNodeCommand(["-e", PROBE_SCRIPT, targetPath]);
  const child = spawn(command, args, { env, stdio: "ignore", windowsHide: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), options.timeoutMs);
    timer.unref?.();
  });
  const exited = new Promise<DirectoryAccess>((resolve) => {
    child.once("error", () => resolve("unreachable"));
    child.once("exit", (code) => resolve(accessForExitCode(code)));
  });
  try {
    const access = await Promise.race([exited, timedOut]);
    if (access === "timeout") child.kill("SIGKILL");
    return access;
  } finally {
    clearTimeout(timer);
  }
}

function accessForExitCode(code: number | null): DirectoryAccess {
  if (code === 0) return "reachable";
  if (code === 3) return "missing";
  return "unreachable";
}
