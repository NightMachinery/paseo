import { mkdirSync } from "node:fs";
import { join } from "node:path";

type ReportLogger = Pick<Console, "info" | "warn">;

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

  log.info("[diagnostics] Node diagnostic reports", { directory });
  const writeReport = (exception?: Error): void => {
    try {
      report.writeReport(undefined, exception);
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
