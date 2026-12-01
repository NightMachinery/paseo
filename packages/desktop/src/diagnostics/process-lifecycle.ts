import { app } from "electron";

type LifecycleLogger = Pick<Console, "info" | "warn" | "error">;

export function logMainProcessEvents(log: LifecycleLogger): void {
  process.on("warning", (warning) => {
    // Electron defaults to warn-with-error-code for unhandled rejections.
    const kind =
      warning.name === "UnhandledPromiseRejectionWarning" ? "unhandledRejection" : "warning";
    log.warn(`[main-process] ${kind}`, warning.stack ?? warning.message);
  });
  // Observe Electron's uncaught exception path, including any rejection escalated
  // by a different Node mode, without intercepting it.
  process.on("uncaughtExceptionMonitor", (error, origin) => {
    log.error(`[main-process] ${origin}`, error.stack ?? error.message);
  });
}

export function logElectronProcessEvents(log: LifecycleLogger): void {
  app.on("child-process-gone", (_event, details) => {
    const { type, reason, exitCode, name, serviceName } = details;
    log.warn("[child-process-gone]", { type, reason, exitCode, name, serviceName });
  });
  app.on("render-process-gone", (_event, contents, details) => {
    log.warn("[render-process-gone]", {
      ...details,
      type: contents.getType(),
      webContentsId: contents.id,
    });
  });
  app.on("web-contents-created", (_event, contents) => {
    const fields = { type: contents.getType(), webContentsId: contents.id };
    contents.on("unresponsive", () => log.warn("[web-contents] unresponsive", fields));
    contents.on("responsive", () => log.info("[web-contents] responsive", fields));
  });
}
