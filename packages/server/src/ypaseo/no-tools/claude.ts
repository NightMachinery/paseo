import { mkdir, lstat, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { AgentSessionConfig } from "../../server/agent/agent-sdk-types.js";

export const noToolsEnv = {
  CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
};

// Claude locates transcripts by working directory. Reuse an empty directory on resume.
export async function scratchDirectory(id: string): Promise<string> {
  const dir = join(tmpdir(), "paseo-no-tools-" + createHash("sha256").update(id).digest("hex"));
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const stat = await lstat(dir);
  if (
    !stat.isDirectory() ||
    (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0)) ||
    (await readdir(dir)).length
  )
    throw new Error("Unsafe noTools working directory");
  return dir;
}

export function guardPrompt(text: string): string {
  return text.replaceAll("@", "@\u2060").replace(/^\s*\//, "Text: /");
}

export function restoreAnswer(text: string): string {
  return text.replaceAll("@\u2060", "@");
}

export function assertClaudeOptions(options: Record<string, unknown> | undefined) {
  for (const key of Object.keys(options ?? {})) {
    if (key !== "fast_mode" && key !== "ultracode")
      throw new Error("Claude noTools refuses provider option " + key);
  }
}

export function noToolsOptions(
  config: AgentSessionConfig,
  launch: Pick<
    Options,
    | "pathToClaudeCodeExecutable"
    | "sessionId"
    | "resume"
    | "thinking"
    | "effort"
    | "persistSession"
    | "env"
  >,
): Options {
  assertClaudeOptions(config.providerOptions);
  return {
    ...launch,
    cwd: config.cwd,
    model: config.model,
    tools: [],
    strictMcpConfig: true,
    settingSources: [],
    skills: [],
    plugins: [],
    extraArgs: { "safe-mode": null },
    settings: { autoMemoryEnabled: false, disableAllHooks: true },
    permissionMode: "default",
    canUseTool: async () => ({ behavior: "deny", message: "This session has no tools." }),
    systemPrompt: ["Answer using only the supplied text.", config.systemPrompt]
      .filter(Boolean)
      .join("\n"),
    env: { ...launch.env, ...noToolsEnv },
    ...(config.answerSchema
      ? { outputFormat: { type: "json_schema", schema: config.answerSchema } }
      : {}),
  };
}

function checkBlock(value: unknown) {
  if (!value || typeof value !== "object" || !("type" in value) || typeof value.type !== "string")
    return;
  if (value.type === "tool_use" && "name" in value && value.name === "StructuredOutput") return;
  if (
    value.type.includes("tool_use") ||
    value.type === "tool_call" ||
    value.type === "mcp_tool_call"
  )
    throw new Error("Unexpected Claude tool call in noTools session");
}

// One guard per process. A prior process's init cannot vouch for a replacement.
export function claudeMessageGuard() {
  let initialized = false;
  return function check(message: Record<string, unknown>) {
    if (message.type === "system" && message.subtype === "init") {
      if (
        !Array.isArray(message.tools) ||
        message.tools.some((name) => name !== "StructuredOutput") ||
        !Array.isArray(message.mcp_servers) ||
        message.mcp_servers.length !== 0
      )
        throw new Error("Unsafe Claude init in noTools session");
      initialized = true;
    }
    if (!initialized && ["assistant", "stream_event", "result"].includes(String(message.type)))
      throw new Error("Missing Claude init in noTools session");
    if (message.type === "tool_progress" && message.tool_name !== "StructuredOutput")
      throw new Error("Unexpected Claude tool progress in noTools session");
    const envelope = message.message;
    if (
      envelope &&
      typeof envelope === "object" &&
      "content" in envelope &&
      Array.isArray(envelope.content)
    ) {
      for (const block of envelope.content) checkBlock(block);
    }
    const event = message.event;
    if (event && typeof event === "object" && "content_block" in event)
      checkBlock(event.content_block);
  };
}
