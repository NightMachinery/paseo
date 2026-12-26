import { ChildProcess } from "node:child_process";
import {
  spawnProcess as spawnCli,
  execCommand as execCli,
  type SpawnProcessOptions as CliSpawnOptions,
} from "@getpaseo/plugin/server";
import {
  createExternalCommandProcessEnv,
  stripAppImageRuntimeEnv,
  type ProcessEnvRecord,
} from "../server/paseo-env.js";

import { invalidateSpawnCommandResolution, resolveSpawnCommand } from "./resolve-spawn-command.js";
import { withoutAppleStub } from "../ypaseo/apple-tool-stubs.js"; // YPaseo fork: see YPASEO.md

export { stripAppImageRuntimeEnv };

interface ExternalEnvOptions {
  baseEnv?: ProcessEnvRecord;
  envMode?: "external" | "internal";
  env?: ProcessEnvRecord;
  envOverlay?: ProcessEnvRecord;
}

export type SpawnProcessOptions = Omit<CliSpawnOptions, "env"> & ExternalEnvOptions;

interface ExecCommandOptions extends ExternalEnvOptions {
  cwd?: string;
  encoding?: BufferEncoding;
  killSignal?: NodeJS.Signals;
  timeout?: number;
  maxBuffer?: number;
  shell?: boolean | string;
  signal?: AbortSignal;
}

interface ExecCommandResult {
  stdout: string;
  stderr: string;
}

export function spawnProcess(
  requestedCommand: string,
  args: string[],
  options?: SpawnProcessOptions,
): ChildProcess {
  const { baseEnv, env, envOverlay, ...spawnOptions } = options ?? {};
  const resolvedBaseEnv = env ?? baseEnv ?? process.env;
  const childEnv =
    options?.envMode === "internal"
      ? ({ ...resolvedBaseEnv, ...envOverlay } as NodeJS.ProcessEnv)
      : createExternalCommandProcessEnv(
          requestedCommand,
          resolvedBaseEnv,
          ...(envOverlay ? [envOverlay] : []),
        );

  // YPaseo fork: see YPASEO.md (Apple's developer tools).
  const command =
    spawnOptions.shell || spawnOptions.wrap
      ? requestedCommand
      : withoutAppleStub(requestedCommand, childEnv.PATH);
  // Shells and launch wrappers receive the original command and resolve it themselves.
  const resolvedCommand =
    spawnOptions.shell || spawnOptions.wrap
      ? command
      : resolveSpawnCommand({ command, pathValue: childEnv.PATH });

  const childOptions = { ...spawnOptions, env: childEnv, signal: options?.signal };
  let child: ChildProcess;
  if (resolvedCommand === command) {
    child = spawnCli(command, args, childOptions);
  } else {
    // Keep argv[0] as the caller wrote it. Only the file the kernel opens changes.
    child = spawnCli(resolvedCommand, args, { argv0: command, ...childOptions });
    if (hasFailedToSpawn(child)) {
      // The cached executable may have disappeared. Consume its queued error and retry the PATH
      // search.
      child.once("error", () => {});
      invalidateSpawnCommandResolution({ command, pathValue: childEnv.PATH });
      child = spawnCli(command, args, childOptions);
    } else {
      invalidateResolutionOnSpawnFailure({ child, command, pathValue: childEnv.PATH });
    }
  }
  return child;
}

/**
 * Whether a spawn has already failed. Node assigns `pid` before `spawn()` returns when the
 * process started, and otherwise queues the `error` event. A child from the process launcher gets
 * its `pid` later, so a missing one there means nothing yet.
 */
function hasFailedToSpawn(child: ChildProcess): boolean {
  return child instanceof ChildProcess && child.pid === undefined;
}

interface InvalidateResolutionOnSpawnFailureOptions {
  child: ChildProcess;
  command: string;
  pathValue: string | undefined;
}

/**
 * A launcher child reports a failed start asynchronously, after the caller holds it, so it cannot
 * be retried. Its error reaches the caller, and the next spawn searches PATH again.
 */
function invalidateResolutionOnSpawnFailure(
  options: InvalidateResolutionOnSpawnFailureOptions,
): void {
  const { child, command, pathValue } = options;
  const onError = (error: Error): void => {
    child.off("spawn", onSpawn);
    if (isSpawnFailure(error)) {
      invalidateSpawnCommandResolution({ command, pathValue });
    }
  };
  const onSpawn = (): void => {
    child.off("error", onError);
  };
  child.once("error", onError);
  child.once("spawn", onSpawn);
}

function isSpawnFailure(error: Error): boolean {
  const { code, syscall } = error as NodeJS.ErrnoException;
  return (
    (code === "ENOENT" || code === "EACCES") &&
    typeof syscall === "string" &&
    syscall.startsWith("spawn")
  );
}

export async function execCommand(
  command: string,
  args: string[],
  options?: ExecCommandOptions,
): Promise<ExecCommandResult> {
  const { baseEnv, env, envOverlay } = options ?? {};
  const resolvedBaseEnv = env ?? baseEnv ?? process.env;
  const childEnv =
    options?.envMode === "internal"
      ? ({ ...resolvedBaseEnv, ...envOverlay } as NodeJS.ProcessEnv)
      : createExternalCommandProcessEnv(
          command,
          resolvedBaseEnv,
          ...(envOverlay ? [envOverlay] : []),
        );

  // YPaseo fork: see YPASEO.md (Apple's developer tools).
  const started = options?.shell ? command : withoutAppleStub(command, childEnv.PATH);
  return execCli(started, args, {
    cwd: options?.cwd,
    env: childEnv,
    shell: options?.shell,
    encoding: options?.encoding ?? "utf8",
    signal: options?.signal,
    killSignal: options?.killSignal,
    timeout: options?.timeout,
    maxBuffer: options?.maxBuffer,
  }) as Promise<ExecCommandResult>;
}
