import { readFileSync } from "node:fs";
import type { Command } from "commander";
import type {
  NoToolsScheduleConfig,
  ScheduleCommand,
  UpdateScheduleNewAgentConfig,
} from "@getpaseo/protocol/schedule/types";

export interface NoToolsFlags {
  tools?: boolean;
  before?: string;
  after?: string;
  beforeJson?: string;
  afterJson?: string;
  beforeTimeout?: string;
  afterTimeout?: string;
  answerSchema?: string;
  clearBefore?: boolean;
  clearAfter?: boolean;
  clearAnswerSchema?: boolean;
}

export function addNoToolsFlags(command: Command, update: boolean) {
  if (update)
    command
      .option("--tools", "Turn off no-tools mode")
      .option("--clear-before", "Remove the command before each run")
      .option("--clear-after", "Remove the command after each run")
      .option("--clear-answer-schema", "Remove the answer schema");
  command
    .option("--no-tools", "Run the model without tools")
    .option("--answer-schema <file>", "Read a JSON Schema from a local file");
  for (const phase of ["before", "after"]) {
    command
      .option("--" + phase + " <cmd>", "Command " + phase + " the run (quoted arguments, no shell)")
      .option("--" + phase + "-json <argv>", "Command " + phase + " the run as a JSON string array")
      .option(
        "--" + phase + "-timeout <seconds>",
        "Time limit for the " + phase + " command (default 120)",
      );
  }
}

function words(text: string): string[] {
  const argv: string[] = [];
  let quote = "",
    arg = "",
    started = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (!quote && /\s/.test(char)) {
      if (started) argv.push(arg);
      arg = "";
      started = false;
      continue;
    }
    started = true;
    if (char === quote) quote = "";
    else if (!quote && (char === "'" || char === '"')) quote = char;
    else if (char === "\\" && quote !== "'") {
      if (i + 1 === text.length) throw new Error("Unfinished command escape");
      if (quote && !['"', "\\", "$", "`", "\n"].includes(text[i + 1])) arg += char;
      else if (text[++i] !== "\n") arg += text[i];
    } else arg += char;
  }
  if (quote) throw new Error("Unclosed command quote");
  if (started) argv.push(arg);
  return argv;
}

function commandOption(
  phase: "before" | "after",
  cmd?: string,
  json?: string,
  timeout?: string,
): ScheduleCommand | undefined {
  if (cmd !== undefined && json !== undefined)
    throw new Error("Choose --" + phase + " or --" + phase + "-json");
  if (cmd === undefined && json === undefined) {
    if (timeout !== undefined) throw new Error("--" + phase + "-timeout needs a command");
    return;
  }
  const argv: unknown = json === undefined ? words(cmd ?? "") : JSON.parse(json);
  if (
    !Array.isArray(argv) ||
    !argv.every((arg) => typeof arg === "string" && !arg.includes("\0")) ||
    !argv[0]?.trim()
  )
    throw new Error("Invalid --" + phase + " argv");
  if (timeout === undefined) return { argv };
  if (!/^[1-9]\d*$/.test(timeout) || Number(timeout) > 2147483)
    throw new Error("Invalid --" + phase + "-timeout in seconds");
  return { argv, timeoutSeconds: Number(timeout) };
}

export function createFields(flags: NoToolsFlags = {}, target?: string): NoToolsScheduleConfig {
  const config: NoToolsScheduleConfig = {};
  if (flags.tools === false) config.noTools = true;
  const before = commandOption("before", flags.before, flags.beforeJson, flags.beforeTimeout);
  const after = commandOption("after", flags.after, flags.afterJson, flags.afterTimeout);
  if (before) config.before = before;
  if (after) config.after = after;
  if (flags.answerSchema !== undefined) {
    const schema = JSON.parse(readFileSync(flags.answerSchema, "utf8"));
    if (!schema || typeof schema !== "object" || Array.isArray(schema))
      throw new Error("--answer-schema needs a JSON object");
    config.answerSchema = schema;
  }
  if (Object.keys(config).length && target && target !== "new-agent")
    throw new Error("No-tools options require a new-agent schedule");
  return config;
}

export function updateFields(flags: NoToolsFlags) {
  const patch: UpdateScheduleNewAgentConfig = createFields(flags);
  if (flags.tools === true) patch.noTools = null;
  for (const [key, clear] of [
    ["before", flags.clearBefore],
    ["after", flags.clearAfter],
    ["answerSchema", flags.clearAnswerSchema],
  ] as const) {
    if (!clear) continue;
    if (patch[key] !== undefined) throw new Error("Cannot set and clear " + key + " together");
    patch[key] = null;
  }
  return patch;
}

export function requireSupport(
  client: { getLastServerInfoMessage(): { features?: { noToolsSchedules?: boolean } } | null },
  config?: UpdateScheduleNewAgentConfig,
) {
  if (
    config &&
    ["noTools", "before", "after", "answerSchema"].some((key) => key in config) &&
    client.getLastServerInfoMessage()?.features?.noToolsSchedules !== true
  )
    throw new Error("Update the Paseo daemon to use no-tools schedules");
}

export function displayFields(config: NoToolsScheduleConfig) {
  const { noTools, before, after, answerSchema } = config;
  return {
    ...(noTools !== undefined ? { noTools } : {}),
    ...(before ? { before } : {}),
    ...(after ? { after } : {}),
    ...(answerSchema ? { answerSchema } : {}),
  };
}
