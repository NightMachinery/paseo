// YPaseo fork: see YPASEO.md (Y version).
import { Command } from "commander";
import type { KnownApp } from "@getpaseo/protocol/ypaseo/known-apps";
import { yVersionLabel } from "@getpaseo/protocol/ypaseo/version";
import { withOutput, type CommandOptions, type OutputSchema } from "../output/index.js";
import { connectToDaemon } from "../utils/client.js";
import { addJsonAndDaemonHostOptions } from "../utils/command-options.js";

/** `2026-12-26 05:12`, in local time. */
function localTime(iso: string): string {
  return new Date(iso).toLocaleString("sv-SE").slice(0, 16);
}

export const knownAppSchema: OutputSchema<KnownApp> = {
  idField: "id",
  columns: [
    { header: "NAME", field: (app) => app.name ?? "(not told)" },
    { header: "PLATFORM", field: (app) => (app.kind === "host" ? "host" : (app.platform ?? "")) },
    { header: "Y", field: (app) => (app.yVersion ? yVersionLabel(app.yVersion) : "not told") },
    { header: "PASEO", field: (app) => app.paseoVersion ?? "" },
    { header: "SEEN", field: (app) => (app.connected ? "now" : localTime(app.lastSeen)) },
  ],
};

export function createAppsCommand(): Command {
  return addJsonAndDaemonHostOptions(
    new Command("apps").description(
      "List the apps that have connected to the daemon, with their versions",
    ),
  ).action(
    withOutput(async (options: CommandOptions, _command: Command) => {
      const client = await connectToDaemon({ target: options.daemonTarget });
      try {
        if (!client.getLastServerInfoMessage()?.features?.yVersion) {
          throw { code: "UNSUPPORTED", message: "This daemon does not list its apps. Update it." };
        }
        const { apps } = await client.listKnownApps();
        return { type: "list", data: apps, schema: knownAppSchema };
      } finally {
        await client.close();
      }
    }),
  );
}
