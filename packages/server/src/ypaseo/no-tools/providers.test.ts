import { expect, test, vi } from "vitest";
import { createTestLogger } from "../../test-utils/test-logger.js";
import { buildProviderRegistry } from "../../server/agent/provider-registry.js";
import { AgentManager } from "../../server/agent/agent-manager.js";
import {
  ACPAgentSession,
  DEFAULT_ACP_CAPABILITIES,
} from "../../server/agent/providers/acp-agent.js";
import { guardPrompt, restoreAnswer } from "./claude.js";
import { runCommand } from "./schedule.js";

const logger = createTestLogger();
test("only owner-configured ACP providers and Claude support noTools", async () => {
  const registry = buildProviderRegistry(logger, {
    providerOverrides: {
      safe: {
        extends: "acp",
        label: "Test ACP",
        command: ["unused"],
        options: { supportsMcpServers: false, noTools: true },
      },
      missing: {
        extends: "acp",
        label: "Test ACP",
        command: ["unused"],
        options: { noTools: true },
      },
      ordinary: {
        extends: "acp",
        label: "Test ACP",
        command: ["unused"],
        options: { supportsMcpServers: false },
      },
    },
  });
  for (const provider of ["safe", "claude"]) expect(registry[provider].supportsNoTools).toBe(true);
  for (const provider of ["missing", "ordinary", "opencode", "codex"])
    expect(registry[provider].supportsNoTools).toBeFalsy();
  const manager = new AgentManager({
    logger,
    clients: { ordinary: registry.ordinary.createClient(logger) },
  });
  await expect(
    manager.createAgent(
      {
        provider: "ordinary",
        cwd: process.cwd(),
        noTools: true,
        providerOptions: { noTools: true, supportsMcpServers: false },
      },
      undefined,
      { approveProjectResources: false },
    ),
  ).rejects.toThrow("does not support noTools");
});
test.each(["tool_call", "tool_call_update", "permission", "read", "write", "terminal"])(
  "ACP rejects %s even with auto accept",
  async (kind) => {
    const session = new ACPAgentSession(
      {
        provider: "acp",
        cwd: process.cwd(),
        noTools: true,
        providerOptions: { auto_accept: true },
      },
      {
        provider: "acp",
        logger,
        defaultCommand: ["unused"],
        defaultModes: [],
        capabilities: DEFAULT_ACP_CAPABILITIES,
      },
    );
    const sessionId = "session";
    const toolCall = { toolCallId: "tool", title: "read", sessionUpdate: "tool_call" as const };
    switch (kind) {
      case "permission":
        expect(
          await session.requestPermission({
            sessionId,
            toolCall,
            options: [{ kind: "allow_once", optionId: "allow", name: "allow" }],
          }),
        ).toEqual({ outcome: { outcome: "cancelled" } });
        break;
      case "read":
        await expect(session.readTextFile({ sessionId, path: "unused" })).rejects.toThrow(
          "noTools",
        );
        break;
      case "write":
        await expect(
          session.writeTextFile({ sessionId, path: "unused", content: "" }),
        ).rejects.toThrow("noTools");
        break;
      case "terminal":
        await expect(session.createTerminal({ sessionId, command: "printf" })).rejects.toThrow(
          "noTools",
        );
        break;
      case "tool_call":
        await session.sessionUpdate({ sessionId, update: toolCall });
        break;
      default:
        await session.sessionUpdate({
          sessionId,
          update: { sessionUpdate: "tool_call_update", toolCallId: "tool" },
        });
    }
    await expect(session.startTurn("continue")).rejects.toThrow("noTools");
  },
);
test("guards all mentions and only reverses the inserted character", () => {
  expect(guardPrompt(' /read @file @"a b"')).toBe('Text: /read @\u2060file @\u2060"a b"');
  const text = "a\u2060b @\u2060 and @name";
  expect(restoreAnswer(guardPrompt(text))).toBe(text);
});
test("terminal environment excludes Paseo secrets and the daemon can stop the group", async () => {
  const controller = new AbortController();
  vi.stubEnv("PASEO_PASSWORD", "test-only");
  try {
    const result = await runCommand(
      {
        argv: [
          process.execPath,
          "-e",
          "console.log(Object.keys(process.env).filter(key=>key.startsWith('PASEO_')).length)",
        ],
      },
      process.cwd(),
      controller.signal,
    );
    expect(result.trim()).toBe("0");
    const pending = runCommand(
      { argv: [process.execPath, "-e", "setInterval(()=>{},1000)"] },
      process.cwd(),
      controller.signal,
    );
    controller.abort();
    await expect(pending).rejects.toThrow("daemon stopped");
  } finally {
    vi.unstubAllEnvs();
  }
});
