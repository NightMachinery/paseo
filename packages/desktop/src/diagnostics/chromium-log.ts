import { closeSync, openSync, readSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

const MAX_LOG_BYTES = 5 * 1024 * 1024;
const ROTATION_INTERVAL_MS = 30_000;

export function rotateChromiumLog(logPath: string, maxBytes = MAX_LOG_BYTES): void {
  const size = statSync(logPath, { throwIfNoEntry: false })?.size ?? 0;
  if (size <= maxBytes) return;

  const fd = openSync(logPath, "r");
  try {
    const tail = Buffer.alloc(maxBytes);
    const bytesRead = readSync(fd, tail, 0, tail.length, size - tail.length);
    writeFileSync(`${logPath}.old`, tail.subarray(0, bytesRead), { mode: 0o600 });
    // Chromium processes append to the open file. Keep its inode so they continue
    // to write to the current log after rotation.
    truncateSync(logPath, 0);
  } finally {
    closeSync(fd);
  }
}

export function enableChromiumLog(logDirectory: string, log: Pick<Console, "info" | "warn">): void {
  if (app.commandLine.hasSwitch("enable-logging") || app.commandLine.hasSwitch("log-file")) return;
  const logPath = join(logDirectory, "chromium.log");
  function rotate(): void {
    try {
      rotateChromiumLog(logPath);
    } catch (error) {
      log.warn("[diagnostics] could not rotate Chromium log", error);
    }
  }
  rotate();
  app.commandLine.appendSwitch("enable-logging", "file");
  app.commandLine.appendSwitch("log-file", logPath);
  if (!app.commandLine.hasSwitch("log-level")) app.commandLine.appendSwitch("log-level", "1");
  setInterval(rotate, ROTATION_INTERVAL_MS).unref();
  log.info("[diagnostics] Chromium log", { logPath });
}
