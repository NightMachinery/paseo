import { mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const REPORT_NAME = /^report\.\d{8}\.\d{6}\.\d+\.\d+\.\d+\.json$/;
const REPORT_LIMIT = 10;
const PRUNE_INTERVAL_MS = 5 * 60 * 1000;

type ReportLogger = Pick<Console, "info" | "warn">;

export function pruneNodeReports(directory: string, limit = REPORT_LIMIT): void {
  const reports = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && REPORT_NAME.test(entry.name))
    .map((entry) => {
      const reportPath = join(directory, entry.name);
      return { reportPath, mtime: statSync(reportPath, { throwIfNoEntry: false })?.mtimeMs ?? 0 };
    })
    .sort((a, b) => b.mtime - a.mtime || b.reportPath.localeCompare(a.reportPath));

  for (const { reportPath } of reports.slice(limit)) {
    try {
      unlinkSync(reportPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}

export function enableNodeReports(
  logDirectory: string,
  log: ReportLogger,
): (() => void) | undefined {
  const report = process.report;
  if (!report) {
    log.warn("[diagnostics] Node diagnostic reports are unavailable");
    return;
  }

  const directory = join(logDirectory, "reports");
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    report.directory = directory;
    if ("excludeEnv" in report) report.excludeEnv = true;
    if ("excludeNetwork" in report) report.excludeNetwork = true;
    report.reportOnFatalError = true;
    report.reportOnUncaughtException = true;
    if (process.platform !== "win32") report.reportOnSignal = true;
  } catch (error) {
    log.warn("[diagnostics] could not configure Node diagnostic reports", error);
    return;
  }

  function prune(): void {
    try {
      pruneNodeReports(directory);
    } catch (error) {
      log.warn("[diagnostics] could not prune Node diagnostic reports", error);
    }
  }
  prune();
  setInterval(prune, PRUNE_INTERVAL_MS).unref();
  log.info("[diagnostics] Node diagnostic reports", { directory });
  const writeReport = (exception?: Error): void => {
    try {
      report.writeReport(undefined, exception);
      prune();
    } catch (error) {
      log.warn("[diagnostics] could not write Node diagnostic report", error);
    }
  };
  process.on("uncaughtExceptionMonitor", (error) => {
    // Node's automatic report is on its fatal path. Electron's handler keeps
    // these exceptions on the handled path without preventing monitor events.
    if (process.listenerCount("uncaughtException") > 0) writeReport(error);
  });
  return writeReport;
}
