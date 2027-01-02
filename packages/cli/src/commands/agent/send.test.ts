import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const daemonTarget = { kind: "endpoint" as const, host: "example.test:12345" };
const agentId = "11111111-1111-4111-8111-111111111111";

const sendAgentMessage = vi.fn();
const waitForFinish = vi.fn();
const close = vi.fn(async () => undefined);

vi.mock("../../utils/client.js", () => ({
  connectToDaemon: vi.fn(async () => ({ sendAgentMessage, waitForFinish, close })),
  getDaemonHost: vi.fn(() => "ws://127.0.0.1:6767"),
}));

import { connectToDaemon } from "../../utils/client.js";
import { addSendOptions, buildNoWaitResult, runSendCommand } from "./send.js";

describe("YPaseo: paseo send's default behavior", () => {
  beforeEach(() => {
    sendAgentMessage.mockReset();
    waitForFinish.mockReset();
    vi.mocked(connectToDaemon).mockClear();
    sendAgentMessage.mockResolvedValue({});
    vi.stubEnv("PASEO_AGENT_ID", "");
    vi.stubEnv("PASEO_SEND_BEHAVIOR", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  async function sentBehavior(options: { behavior?: "interrupt" | "steer" | "queue" } = {}) {
    await runSendCommand(agentId, "hello", { daemonTarget, wait: false, ...options }, {} as never);
    return sendAgentMessage.mock.calls[0]?.[2]?.activeTurnBehavior;
  }

  it("steers by default for a caller that is not an agent", async () => {
    expect(await sentBehavior()).toBe("steer");
  });

  it("leaves an agent caller's default to the daemon, which queues it", async () => {
    vi.stubEnv("PASEO_AGENT_ID", "22222222-2222-4222-8222-222222222222");
    expect(await sentBehavior()).toBeUndefined();
  });

  it("uses PASEO_SEND_BEHAVIOR for an agent caller too", async () => {
    vi.stubEnv("PASEO_AGENT_ID", "22222222-2222-4222-8222-222222222222");
    vi.stubEnv("PASEO_SEND_BEHAVIOR", "steer");
    expect(await sentBehavior()).toBe("steer");
  });

  it("uses PASEO_SEND_BEHAVIOR when --behavior is absent", async () => {
    vi.stubEnv("PASEO_SEND_BEHAVIOR", "queue");
    expect(await sentBehavior()).toBe("queue");
  });

  it("lets --behavior override PASEO_SEND_BEHAVIOR", async () => {
    vi.stubEnv("PASEO_SEND_BEHAVIOR", "interrupt");
    expect(await sentBehavior({ behavior: "queue" })).toBe("queue");
  });

  it("rejects an unknown PASEO_SEND_BEHAVIOR, naming it and the choices, and sends nothing", async () => {
    vi.stubEnv("PASEO_SEND_BEHAVIOR", "later");
    await expect(
      runSendCommand(agentId, "hello", { daemonTarget, wait: false }, {} as never),
    ).rejects.toMatchObject({
      code: "INVALID_SEND_BEHAVIOR",
      message: 'PASEO_SEND_BEHAVIOR is "later"; it must be one of: interrupt, steer, queue',
    });
    expect(connectToDaemon).not.toHaveBeenCalled();
    expect(sendAgentMessage).not.toHaveBeenCalled();
  });

  it("names the variable in --behavior's help", () => {
    expect(addSendOptions(new Command("send")).helpInformation()).toContain("$PASEO_SEND_BEHAVIOR");
  });
});

// YPaseo fork: see YPASEO.md (queue-own-turn).
describe("YPaseo: paseo send --batchable", () => {
  beforeEach(() => {
    sendAgentMessage.mockReset();
    sendAgentMessage.mockResolvedValue({});
  });

  async function sentBatchable(args: string[]) {
    const command = addSendOptions(new Command("send")).exitOverride();
    command.parse([agentId, "hello", ...args], { from: "user" });
    await runSendCommand(
      agentId,
      "hello",
      { ...command.opts(), daemonTarget, wait: false },
      {} as never,
    );
    return sendAgentMessage.mock.calls[0]?.[2]?.batchable;
  }

  it("leaves batching to the daemon when neither flag is given", async () => {
    expect(await sentBatchable([])).toBeUndefined();
  });

  it("sends the explicit choice", async () => {
    expect(await sentBatchable(["--batchable"])).toBe(true);
    sendAgentMessage.mockClear();
    expect(await sentBatchable(["--no-batchable"])).toBe(false);
  });
});

describe("runSendCommand prompt sources", () => {
  const daemonTarget = { kind: "endpoint" as const, host: "example.test:12345" };

  it.each([
    { prompt: "hello", options: { prompt: "again" } },
    { prompt: "hello", options: { promptFile: "prompt.txt" } },
    { prompt: undefined, options: { prompt: "hello", promptFile: "prompt.txt" } },
  ])("rejects more than one: $prompt $options", async ({ prompt, options }) => {
    await expect(
      runSendCommand(agentId, prompt, { ...options, daemonTarget }, new Command()),
    ).rejects.toMatchObject({ code: "CONFLICTING_PROMPT_INPUT" });
  });
});

describe("buildNoWaitResult", () => {
  it("reports the behavior the host applied to an agent's message", () => {
    expect(
      buildNoWaitResult(agentId, {
        deliveryStatus: "queued",
        activeTurnBehavior: "steer",
        guidance: "The agent is idle, so your message starts a turn now.",
      }),
    ).toEqual({
      agentId,
      status: "queued",
      activeTurnBehavior: "steer",
      message: "The agent is idle, so your message starts a turn now.",
    });
  });

  it("reports dispatched disposition and post-attempt guidance when not queued", () => {
    expect(
      buildNoWaitResult(agentId, {
        disposition: "steered",
        activeTurnBehavior: "steer",
        guidance:
          "Steered the running turn. The agent reads your message at its next step and keeps working.",
      }),
    ).toEqual({
      agentId,
      status: "sent",
      disposition: "steered",
      activeTurnBehavior: "steer",
      message:
        "Steered the running turn. The agent reads your message at its next step and keeps working.",
    });
  });

  it("leaves the behavior out when the host does not report one", () => {
    expect(buildNoWaitResult(agentId, {})).toEqual({
      agentId,
      status: "sent",
      message: "Message sent, not waiting for completion",
    });
  });
});

it("sends the requested steer mode and displays the daemon's rejection", async () => {
  const rejection = "A steer cannot change the mode of a running turn.";
  const rejectingSend = vi.fn().mockRejectedValue(new Error(rejection));
  const closeClient = vi.fn().mockResolvedValue(undefined);
  const client = { sendAgentMessage: rejectingSend, close: closeClient } as unknown as Awaited<
    ReturnType<typeof connectToDaemon>
  >;
  vi.mocked(connectToDaemon).mockResolvedValue(client);
  const cmd = addSendOptions(new Command());
  cmd.parse([agentId, "Change course", "--behavior", "steer", "--mode", "mode-b"], {
    from: "user",
  });

  await expect(runSendCommand(agentId, "Change course", cmd.opts(), cmd)).rejects.toMatchObject({
    code: "SEND_FAILED",
    message: expect.stringContaining(rejection),
  });
  expect(rejectingSend).toHaveBeenCalledWith(
    agentId,
    "Change course",
    expect.objectContaining({ activeTurnBehavior: "steer", sessionMode: "mode-b" }),
  );
  expect(closeClient).toHaveBeenCalledOnce();
});
