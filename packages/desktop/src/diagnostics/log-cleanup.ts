import { type Stats, lstatSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join, resolve, sep } from "node:path";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_LOG_AGE_MS = 30 * DAY_MS;
const MAX_LOG_BYTES = 200_000_000;

type FileInfo = Pick<
  Stats,
  "isFile" | "isDirectory" | "size" | "mtimeMs" | "ctimeMs" | "dev" | "ino"
>;

interface CleanupFileSystem {
  list(directory: string): string[];
  stat(path: string, followLinks?: boolean): FileInfo | undefined;
  remove(path: string): void;
}

const disk: CleanupFileSystem = {
  list: readdirSync,
  stat: (path, followLinks) =>
    (followLinks ? statSync : lstatSync)(path, { throwIfNoEntry: false }),
  remove: unlinkSync,
};

interface CleanupPaths {
  logs: string;
  crashDumps?: string;
  activeLogs: string[];
}

interface DiagnosticFile {
  path: string;
  info: FileInfo;
  isDump: boolean;
  active: boolean;
}

function collectDiagnosticFiles(
  paths: CleanupPaths,
  fs: CleanupFileSystem,
): {
  files: DiagnosticFile[];
  errors: number;
} {
  const logs = resolve(paths.logs);
  const crashDumps = paths.crashDumps && resolve(paths.crashDumps);
  const inProgressDumps = crashDumps && join(crashDumps, "new") + sep;
  const activeLogs = new Set(paths.activeLogs.filter(Boolean).map((path) => resolve(path)));
  const files = new Map<string, DiagnosticFile>();
  let errors = 0;

  function recordError(error: unknown): void {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") errors++;
  }

  const activeFileIds = new Set<string>();
  for (const path of activeLogs) {
    try {
      const info = fs.stat(path, true);
      if (info?.isFile()) activeFileIds.add(`${info.dev}:${info.ino}`);
    } catch (error) {
      recordError(error);
    }
  }

  function scan(path: string, isDump: boolean): void {
    // Crashpad's database may live inside the logs directory. Scan it separately
    // so settings, locks, and metadata never become deletion candidates.
    if (!isDump && path === crashDumps) return;
    try {
      const info = fs.stat(path);
      if (info?.isDirectory()) {
        for (const name of fs.list(path)) scan(join(path, name), isDump);
      } else if (info?.isFile() && (!isDump || path.endsWith(".dmp"))) {
        files.set(path, {
          path,
          info,
          isDump,
          active:
            activeLogs.has(path) ||
            activeFileIds.has(`${info.dev}:${info.ino}`) ||
            Boolean(inProgressDumps && path.startsWith(inProgressDumps)),
        });
      }
    } catch (error) {
      recordError(error);
    }
  }

  scan(logs, false);
  if (crashDumps) scan(crashDumps, true);

  return { files: [...files.values()], errors };
}

export function cleanDiagnosticLogs(
  paths: CleanupPaths,
  now = Date.now(),
  fs: CleanupFileSystem = disk,
): {
  removedLogs: number;
  removedDumps: number;
  freedBytes: number;
  remainingBytes: number;
  errors: number;
} {
  const { files, errors: scanErrors } = collectDiagnosticFiles(paths, fs);
  let errors = scanErrors;
  const oldestFirst = files.sort(
    (a, b) => a.info.mtimeMs - b.info.mtimeMs || a.path.localeCompare(b.path),
  );
  let remainingBytes = oldestFirst.reduce((total, file) => total + file.info.size, 0);
  let removedLogs = 0;
  let removedDumps = 0;
  let freedBytes = 0;

  for (const { path, info, isDump, active } of oldestFirst) {
    if (active || (info.mtimeMs >= now - MAX_LOG_AGE_MS && remainingBytes < MAX_LOG_BYTES))
      continue;
    try {
      // A file can be replaced or written to after the scan, for example by Crashpad.
      const current = fs.stat(path);
      if (!current?.isFile()) {
        remainingBytes -= info.size;
        continue;
      }
      if (
        current.dev !== info.dev ||
        current.ino !== info.ino ||
        current.size !== info.size ||
        current.mtimeMs !== info.mtimeMs ||
        current.ctimeMs !== info.ctimeMs
      ) {
        remainingBytes += current.size - info.size;
        continue;
      }
      fs.remove(path);
      remainingBytes -= info.size;
      freedBytes += info.size;
      if (isDump) removedDumps++;
      else removedLogs++;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") remainingBytes -= info.size;
      else errors++;
    }
  }
  return { removedLogs, removedDumps, freedBytes, remainingBytes, errors };
}

export function startLogCleanup(
  getPaths: () => CleanupPaths,
  log: Pick<Console, "info" | "warn">,
): void {
  function cleanup(): void {
    try {
      const { removedLogs, removedDumps, freedBytes, remainingBytes, errors } =
        cleanDiagnosticLogs(getPaths());
      const summary = `[diagnostics] log cleanup removedLogs=${removedLogs} removedDumps=${removedDumps} freedBytes=${freedBytes} remainingBytes=${remainingBytes} errors=${errors}`;
      if (errors || remainingBytes >= MAX_LOG_BYTES) log.warn(summary);
      else log.info(summary);
    } catch (error) {
      log.warn(
        `[diagnostics] log cleanup failed (${(error as NodeJS.ErrnoException).code ?? "unknown error"})`,
      );
    }
  }
  cleanup();
  setInterval(cleanup, DAY_MS).unref();
}
