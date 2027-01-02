import { type NoToolsFlags, requireSupport } from "../../ypaseo/no-tools.js"; // YPaseo fork: see YPASEO.md
import type { Command } from "commander";
import type { InspectRow, ListResult } from "../../output/index.js";
import { createScheduleInspectRows, createScheduleInspectSchema } from "./schema.js";
import {
  connectScheduleClient,
  parseScheduleUpdateInput,
  requireNewAgentSchedule,
  toScheduleCommandError,
  type ScheduleCommandOptions,
} from "./shared.js";

export interface ScheduleUpdateOptions extends ScheduleCommandOptions, NoToolsFlags {
  // YPaseo fork: see YPASEO.md
  every?: string;
  cron?: string;
  timezone?: string;
  name?: string;
  prompt?: string;
  provider?: string;
  model?: string;
  mode?: string;
  cwd?: string;
  archiveOnFinish?: boolean;
  maxRuns?: string | false;
  expiresIn?: string | false;
}

export async function runUpdateCommand(
  id: string,
  options: ScheduleUpdateOptions,
  _command: Command,
): Promise<ListResult<InspectRow>> {
  const input = parseScheduleUpdateInput({
    daemonTarget: options.daemonTarget,
    id,
    flags: options, // YPaseo fork: see YPASEO.md
    every: options.every,
    cron: options.cron,
    timezone: options.timezone,
    name: options.name,
    prompt: options.prompt,
    provider: options.provider,
    model: options.model,
    mode: options.mode,
    cwd: options.cwd,
    archiveOnFinish: options.archiveOnFinish,
    maxRuns: options.maxRuns === false ? undefined : options.maxRuns,
    expiresIn: options.expiresIn === false ? undefined : options.expiresIn,
    clearMaxRuns: options.maxRuns === false,
    clearExpires: options.expiresIn === false,
  });
  const { client } = await connectScheduleClient(options.daemonTarget);
  try {
    requireSupport(client, input.newAgentConfig); // YPaseo fork: see YPASEO.md
    await requireNewAgentSchedule(client, id);
    const payload = await client.scheduleUpdate(input);
    if (payload.error || !payload.schedule) {
      throw new Error(payload.error ?? `Failed to update schedule: ${id}`);
    }
    return {
      type: "list",
      data: createScheduleInspectRows(payload.schedule),
      schema: createScheduleInspectSchema(payload.schedule),
    };
  } catch (error) {
    throw toScheduleCommandError("SCHEDULE_UPDATE_FAILED", "update schedule", error);
  } finally {
    await client.close().catch(() => {});
  }
}
