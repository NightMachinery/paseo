import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Query } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, test, vi } from "vitest";

import { createTempDirSync, removeTempDirSync } from "../../../../test-utils/temp-dir.js";
import { createTestLogger } from "../../../../test-utils/test-logger.js";
import type { AgentLaunchContext } from "../../agent-sdk-types.js";
import { ClaudeAgentClient } from "./agent.js";
import { claudeQuery, type ClaudeQueryInput } from "./query.js";

function createQueryMock(events: unknown[]): Query {
  let index = 0;
  return {
    next: vi.fn(async () =>
      index < events.length
        ? { done: false, value: events[index++] }
        : { done: true, value: undefined },
    ),
    return: vi.fn(async () => ({ done: true, value: undefined })),
    interrupt: vi.fn(async () => undefined),
    close: vi.fn(() => undefined),
    setPermissionMode: vi.fn(async () => undefined),
    setModel: vi.fn(async () => undefined),
    supportedModels: vi.fn(async () => [{ value: "opus", displayName: "Opus" }]),
    supportedCommands: vi.fn(async () => []),
    rewindFiles: vi.fn(async () => ({ canRewind: true })),
    [Symbol.asyncIterator]() {
      return this;
    },
  } as Query;
}

// YPaseo fork: see YPASEO.md
async function readSubmittedContent(prompt: ClaudeQueryInput["prompt"]) {
  if (typeof prompt === "string") throw new Error("expected SDK input stream");
  const next = await prompt[Symbol.asyncIterator]().next();
  return next.value?.message.content;
}

describe("Claude SDK env", () => {
  test.each(
    ["node", "bun", process.execPath].flatMap((command) =>
      [undefined, "Paseo", "custom-client"].map((entrypoint) => ({ command, entrypoint })),
    ),
  )(
    "preserves explicit launch identity $entrypoint and the SDK version in $command while clearing inherited session env",
    async ({ command, entrypoint }) => {
      // A daemon started from a Claude Code terminal carries that session's env.
      vi.stubEnv("CLAUDECODE", "1");
      vi.stubEnv("CLAUDE_CODE_ENTRYPOINT", "cli");
      let output = "";
      let exited = Promise.resolve<unknown[]>([]);
      const query = claudeQuery(
        { prompt: "", options: {} },
        {
          runtimeSettings: { env: { CLAUDE_CODE_ENTRYPOINT: "sdk-ts" } },
          launchEnv: entrypoint === undefined ? {} : { CLAUDE_CODE_ENTRYPOINT: entrypoint },
          wrap: undefined,
          queryFactory: ({ options }) => {
            if (!options.spawnClaudeCodeProcess) {
              throw new Error("Missing Claude process launcher");
            }
            const child = options.spawnClaudeCodeProcess({
              command,
              args: [
                "-e",
                "process.stdout.write(JSON.stringify({ entrypoint: process.env.CLAUDE_CODE_ENTRYPOINT, parentSession: process.env.CLAUDECODE ?? null, sdkVersion: process.env.CLAUDE_AGENT_SDK_VERSION ?? null }))",
              ],
              cwd: process.cwd(),
              env: {
                ...process.env,
                CLAUDE_CODE_ENTRYPOINT: "sdk-ts",
                CLAUDECODE: "1",
                CLAUDE_AGENT_SDK_VERSION: "0.3.326",
              },
              signal: new AbortController().signal,
            });
            child.stdout.on("data", (chunk: Buffer) => {
              output += chunk.toString();
            });
            exited = once(child, "close");
            return createQueryMock([]);
          },
        },
      );

      try {
        expect(await exited).toEqual([0, null]);
        expect(JSON.parse(output)).toEqual({
          ...(entrypoint === undefined ? {} : { entrypoint }),
          parentSession: null,
          sdkVersion: "0.3.326",
        });
      } finally {
        query.close();
        vi.unstubAllEnvs();
      }
    },
  );

  test("reads the Claude Code launch version through the session's launch wrap", async () => {
    const root = createTempDirSync("claude-version-probe-");
    const launchesFile = join(root, "wrapped-launches");
    const wrapper = join(root, "wrap.cjs");
    writeFileSync(
      wrapper,
      `require("node:fs").appendFileSync(${JSON.stringify(launchesFile)}, JSON.stringify(process.argv.slice(2)));
process.stdout.write("2.1.999 (Claude Code)");`,
    );
    const client = new ClaudeAgentClient({
      logger: createTestLogger(),
      queryFactory: () =>
        createQueryMock([
          { type: "system", subtype: "init", session_id: "probe", model: "opus" },
          {
            type: "result",
            subtype: "success",
            usage: { input_tokens: 1, cache_read_input_tokens: 0, output_tokens: 1 },
            total_cost_usd: 0,
          },
        ]),
      resolveBinary: async () => "/test/claude/bin",
    });
    const session = await client.createSession(
      {
        provider: "claude",
        cwd: root,
        // The version is only read when there are external MCP servers to deliver.
        mcpServers: { docs: { type: "http", url: "http://127.0.0.1/docs" } },
      },
      { wrap: [process.execPath, wrapper] },
    );

    try {
      await session.run("version check");
      expect(readFileSync(launchesFile, "utf8")).toBe(
        JSON.stringify(["/test/claude/bin", "--version"]),
      );
    } finally {
      await session.close();
      removeTempDirSync(root);
    }
  });

  test("forwards launch-context env through Claude process env", async () => {
    let capturedEnv: Record<string, string | undefined> | undefined;
    let capturedPerTaskStopAffordance: boolean | undefined;
    const launchContext: AgentLaunchContext = {
      env: {
        PASEO_AGENT_ID: "00000000-0000-4000-8000-000000000201",
        PASEO_TEST_FLAG: "launch-value",
      },
    };
    const queryFactory = vi.fn(({ options }: ClaudeQueryInput) => {
      capturedEnv = options.env;
      capturedPerTaskStopAffordance = options.perTaskStopAffordance;
      return createQueryMock([
        {
          type: "system",
          subtype: "init",
          session_id: "managed-agent-env-session",
          permissionMode: "default",
          model: "opus",
        },
        {
          type: "assistant",
          message: { content: "done" },
        },
        {
          type: "result",
          subtype: "success",
          usage: {
            input_tokens: 1,
            cache_read_input_tokens: 0,
            output_tokens: 1,
          },
          total_cost_usd: 0,
        },
      ]);
    });

    const client = new ClaudeAgentClient({
      logger: createTestLogger(),
      queryFactory,
      resolveBinary: async () => "/test/claude/bin",
      runtimeSettings: {
        env: {
          MCP_TIMEOUT: "claude-startup-timeout",
          MCP_TOOL_TIMEOUT: "claude-tool-timeout",
        },
      },
    });
    const session = await client.createSession(
      {
        provider: "claude",
        cwd: process.cwd(),
      },
      launchContext,
    );

    try {
      const result = await session.run("env check");
      expect(result.sessionId).toBe("managed-agent-env-session");
      expect(capturedEnv?.PASEO_AGENT_ID).toBe(launchContext.env?.PASEO_AGENT_ID);
      expect(capturedEnv?.PASEO_TEST_FLAG).toBe(launchContext.env?.PASEO_TEST_FLAG);
      expect(capturedEnv?.MCP_TIMEOUT).toBe("claude-startup-timeout");
      expect(capturedEnv?.MCP_TOOL_TIMEOUT).toBe("claude-tool-timeout");
      expect(session.usageSession?.()?.env).toBe(capturedEnv);
      // Paseo reads session_state_changed to know when an autonomous turn is over.
      expect(capturedEnv?.CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS).toBe("1");
      // Without it, Stop and replace kill every background subagent along with the turn.
      expect(capturedPerTaskStopAffordance).toBe(true);
    } finally {
      await session.close();
      expect(session.usageSession?.()).toBeNull();
    }
  });

  // YPaseo fork: see YPASEO.md
  describe("noTools", () => {
    const init = {
      type: "system",
      subtype: "init",
      session_id: "persisted-no-tools",
      model: "opus",
      permissionMode: "default",
      tools: ["StructuredOutput"],
      mcp_servers: [],
    };
    const result = {
      type: "result",
      subtype: "success",
      uuid: "answer",
      result: "ignored",
      structured_output: { text: "a@\u2060b\u2060" },
      usage: { input_tokens: 1, output_tokens: 1 },
      total_cost_usd: 0,
    };
    const config = {
      provider: "claude",
      cwd: process.cwd(),
      noTools: true,
      answerSchema: { type: "object" },
      modeId: "bypassPermissions",
      systemPrompt: "Only releases",
      pluginAppendSystemPrompt: ["bad"],
    };
    test.each([
      ["extra tool", [{ ...init, tools: ["Bash"] }]],
      ["MCP", [{ ...init, mcp_servers: [{ name: "paseo" }] }]],
      ["missing init", []],
      [
        "call after init",
        [init, { type: "assistant", message: { content: [{ type: "tool_use", name: "Bash" }] } }],
      ],
      [
        "streamed call",
        [
          init,
          {
            type: "stream_event",
            event: { content_block: { type: "server_tool_use", name: "web_search" } },
          },
        ],
      ],
    ] as const)("fails and interrupts on %s", async (_, events) => {
      const query = createQueryMock([...events, result]);
      const client = new ClaudeAgentClient({
        logger: createTestLogger(),
        queryFactory: () => query,
        resolveBinary: async () => "/test/claude",
      });
      const session = await client.createSession(config);
      try {
        await expect(session.run("read @note")).rejects.toThrow(/noTools/);
        expect(query.interrupt).toHaveBeenCalled();
      } finally {
        await session.close();
      }
    });
    test("restores isolated options after a restart", async () => {
      const launches: ClaudeQueryInput["options"][] = [];
      const sent: Promise<unknown>[] = [];
      const client = () =>
        new ClaudeAgentClient({
          logger: createTestLogger(),
          resolveBinary: async () => "/test/claude",
          queryFactory: ({ options, prompt }) => {
            sent.push(readSubmittedContent(prompt));
            launches.push(options);
            return createQueryMock([init, result]);
          },
        });
      const first = await client().createSession(config);
      const answer = await first.run("/read @note");
      expect(answer.finalText).toBe('{"text":"a@b\u2060"}');
      const handle = first.describePersistence()!;
      await first.close();
      const resumed = await client().resumeSession(handle);
      try {
        await expect(resumed.setMode?.("bypassPermissions")).rejects.toThrow("default mode");
        await resumed.run("again @note");
        expect(launches).toHaveLength(2);
        expect(launches[1].resume).toBe(init.session_id);
        expect(await Promise.all(sent)).toEqual([
          [{ type: "text", text: "Text: /read @\u2060note" }],
          [{ type: "text", text: "again @\u2060note" }],
        ]);
        for (const options of launches) {
          expect(options).toMatchObject({
            tools: [],
            strictMcpConfig: true,
            skills: [],
            plugins: [],
            settingSources: [],
            extraArgs: { "safe-mode": null },
            permissionMode: "default",
            settings: { autoMemoryEnabled: false, disableAllHooks: true },
            outputFormat: { type: "json_schema", schema: config.answerSchema },
            env: { CLAUDE_CODE_DISABLE_ATTACHMENTS: "1" },
          });
          expect(options.systemPrompt).toBe("Answer using only the supplied text.\nOnly releases");
          for (const key of [
            "mcpServers",
            "agents",
            "hooks",
            "additionalDirectories",
            "allowedTools",
            "allowDangerouslySkipPermissions",
          ])
            expect(options).not.toHaveProperty(key);
        }
      } finally {
        await resumed.close();
      }
    });
    test.each([
      "allowedTools",
      "additionalDirectories",
      "extraArgs",
      "settings",
      "sandbox",
      "skills",
      "agents",
      "tools",
      "mcpServers",
      "plugins",
    ])("refuses %s", async (key) => {
      const client = new ClaudeAgentClient({ logger: createTestLogger() });
      await expect(
        client.createSession({ ...config, providerOptions: { [key]: [] } }),
      ).rejects.toThrow(key);
    });
  });

  test("resume uses current plugin instructions and excludes them from persistence", async () => {
    const prompts: unknown[] = [];
    const queryFactory = ({ options }: ClaudeQueryInput) => {
      prompts.push(options.systemPrompt);
      return createQueryMock([
        {
          type: "system",
          subtype: "init",
          session_id: "persisted-session",
          permissionMode: "default",
          model: "opus",
        },
        { type: "assistant", message: { content: "done" } },
        {
          type: "result",
          subtype: "success",
          usage: { input_tokens: 1, cache_read_input_tokens: 0, output_tokens: 1 },
          total_cost_usd: 0,
        },
      ]);
    };
    const client = new ClaudeAgentClient({
      logger: createTestLogger(),
      queryFactory,
      resolveBinary: async () => "/test/claude/bin",
    });
    const first = await client.createSession({
      provider: "claude",
      cwd: process.cwd(),
      pluginAppendSystemPrompt: ["Plugin instructions"],
    });
    await first.run("first");
    const handle = first.describePersistence()!;
    expect(handle.metadata).not.toHaveProperty("pluginAppendSystemPrompt");
    await first.close();
    const resumed = await client.resumeSession(handle, {
      cwd: process.cwd(),
      pluginAppendSystemPrompt: undefined,
    });
    try {
      await resumed.run("after disable");
      expect(prompts).toEqual([
        { type: "preset", preset: "claude_code", append: "Plugin instructions" },
        { type: "preset", preset: "claude_code", append: "", snapshot: false },
      ]);
    } finally {
      await resumed.close();
    }
  });

  test("forwards launch-context env through Claude resume env", async () => {
    let capturedEnv: Record<string, string | undefined> | undefined;
    const launchContext: AgentLaunchContext = {
      env: {
        PASEO_AGENT_ID: "00000000-0000-4000-8000-000000000202",
        PASEO_TEST_FLAG: "resume-launch-value",
      },
    };
    const queryFactory = vi.fn(({ options }: ClaudeQueryInput) => {
      capturedEnv = options.env;
      return createQueryMock([
        {
          type: "system",
          subtype: "init",
          session_id: "persisted-session",
          permissionMode: "default",
          model: "opus",
        },
        {
          type: "assistant",
          message: { content: "done" },
        },
        {
          type: "result",
          subtype: "success",
          usage: {
            input_tokens: 1,
            cache_read_input_tokens: 0,
            output_tokens: 1,
          },
          total_cost_usd: 0,
        },
      ]);
    });

    const client = new ClaudeAgentClient({
      logger: createTestLogger(),
      queryFactory,
      resolveBinary: async () => "/test/claude/bin",
    });
    const session = await client.resumeSession(
      {
        provider: "claude",
        sessionId: "persisted-session",
        metadata: {
          cwd: process.cwd(),
        },
      },
      {
        cwd: process.cwd(),
      },
      launchContext,
    );

    try {
      const descriptor = session.usageSession?.();
      expect(descriptor?.env.PASEO_TEST_FLAG).toBe("resume-launch-value");
      expect(descriptor?.sessionKey).toEqual(expect.any(String));
      expect(queryFactory).not.toHaveBeenCalled();
      const result = await session.run("resume env check");
      expect(session.usageSession?.()?.sessionKey).toBe(descriptor?.sessionKey);
      expect(capturedEnv).toBe(descriptor?.env);
      expect(result.sessionId).toBe("persisted-session");
      expect(capturedEnv?.PASEO_AGENT_ID).toBe(launchContext.env?.PASEO_AGENT_ID);
      expect(capturedEnv?.PASEO_TEST_FLAG).toBe(launchContext.env?.PASEO_TEST_FLAG);
    } finally {
      await session.close();
      expect(session.usageSession?.()).toBeNull();
    }
  });
});
