import { app, crashReporter } from "electron";

type CrashLogger = Pick<Console, "info" | "warn">;

export function startLocalCrashReporter(log: CrashLogger): void {
  try {
    crashReporter.start({ uploadToServer: false, ignoreSystemCrashHandler: false });
    log.info("[diagnostics] Crashpad minidumps", { directory: app.getPath("crashDumps") });
  } catch (error) {
    log.warn("[diagnostics] could not start Crashpad", error);
  }
}
