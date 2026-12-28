import { type NoToolsFlags, requireSupport } from "../../ypaseo/no-tools.js"; // YPaseo fork: see YPASEO.md
import type { Command } from "commander";
import type { SingleResult } from "../../output/index.js";
import { scheduleSchema } from "./schema.js";
import {
  connectScheduleClient,
  parseScheduleCreateInput,
  toScheduleCommandError,
  toScheduleRow,
  type ScheduleCommandOptions,
  type ScheduleRow,
} from "./shared.js";

export interface ScheduleCreateOptions extends ScheduleCommandOptions, NoToolsFlags {
  // YPaseo fork: see YPASEO.md
  every?: string;
  cron?: string;
  timezone?: string;
  name?: string;
  target?: string;
  provider?: string;
  mode?: string;
  thinking?: string;
  cwd?: string;
  archiveOnFinish?: boolean;
  maxRuns?: string;
  expiresIn?: string;
  runNow?: boolean;
}

export async function runCreateCommand(
  prompt: string,
  options: ScheduleCreateOptions,
  command: Command,
): Promise<SingleResult<ScheduleRow>> {
  const runNowSource = command.getOptionValueSource("runNow");
  const runNow = runNowSource === "cli" ? Boolean(options.runNow) : undefined;
  const input = parseScheduleCreateInput({
    prompt,
    flags: options, // YPaseo fork: see YPASEO.md
    every: options.every,
    cron: options.cron,
    timezone: options.timezone,
    name: options.name,
    target: options.target,
    provider: options.provider,
    mode: options.mode,
    thinking: options.thinking,
    cwd: options.cwd,
    archiveOnFinish: options.archiveOnFinish,
    daemonTarget: options.daemonTarget,
    maxRuns: options.maxRuns,
    expiresIn: options.expiresIn,
    runNow,
  });
  const { client } = await connectScheduleClient(options.daemonTarget);
  try {
    if (input.target.type === "new-agent") requireSupport(client, input.target.config); // YPaseo fork: see YPASEO.md
    const payload = await client.scheduleCreate(input);
    if (payload.error || !payload.schedule) {
      throw new Error(payload.error ?? "Schedule creation failed");
    }
    return {
      type: "single",
      data: toScheduleRow(payload.schedule),
      schema: scheduleSchema,
    };
  } catch (error) {
    throw toScheduleCommandError("SCHEDULE_CREATE_FAILED", "create schedule", error);
  } finally {
    await client.close().catch(() => {});
  }
}
