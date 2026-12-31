// YPaseo fork: see YPASEO.md (compaction limits).
import pino from "pino";
import { beforeEach, describe, expect, test } from "vitest";
import { COMPACT_AT_LABEL, WORKSPACE_COMPACTION_KEY } from "@getpaseo/protocol/ypaseo/compaction";
import { AgentCompaction } from "./agents.js";
import { CLAUDE_WINDOW_ENV } from "./claude-window.js";
import { ClaudeCompaction } from "./session.js";

let restarts: number;
let ownWindow: number | undefined;
let session: ClaudeCompaction;
let limits: AgentCompaction;
let agent: Parameters<AgentCompaction["prepareTurn"]>[0];
const idle = () => false;
const status = () => agent.runtimeInfo?.extra?.compaction;

beforeEach(() => {
  restarts = 0;
  ownWindow = 400_000;
  session = new ClaudeCompaction({
    ownWindow: async () => ownWindow,
    restart: () => {
      restarts += 1;
    },
  });
  limits = new AgentCompaction({
    baseProvider: (provider) => (provider === "claude-work" ? "claude" : null),
    logger: () => pino({ level: "silent" }),
  });
  limits.workspaceMetadata = async () => ({
    [WORKSPACE_COMPACTION_KEY]: { compactAt: 250_000 },
  });
  agent = {
    id: "a",
    provider: "claude-work",
    workspaceId: "w",
    labels: {},
    session: { compaction: session },
    runtimeInfo: { extra: { kept: 1 } },
  };
});

test("knows the program behind a provider that extends another", () => {
  expect(limits.programs(["claude", "claude-work", "codex", "pi"])).toEqual({
    claude: "claude",
    "claude-work": "claude",
    codex: "codex",
  });
});

describe("at the start of a turn", () => {
  test("gives the chat its workspace's number, once", async () => {
    await limits.prepareTurn(agent, idle);
    await limits.prepareTurn(agent, idle);
    expect(restarts).toBe(1);
    expect(session.settings()).toEqual({ autoCompactWindow: 283_000 });
    expect(status()).toEqual({ program: "claude", limit: 250_000, own: 367_000 });
    expect(agent.runtimeInfo?.extra?.kept).toBe(1);
  });

  test("goes back to Claude's own setting", async () => {
    await limits.prepareTurn(agent, idle);
    agent.labels = { [COMPACT_AT_LABEL]: "none" };
    await limits.prepareTurn(agent, idle);
    expect(restarts).toBe(2);
    expect(session.settings()).toEqual({});
    expect(status()).toEqual({ program: "claude", own: 367_000 });
  });

  test("keeps the earlier limit while background work runs", async () => {
    await limits.prepareTurn(agent, () => true);
    expect(restarts).toBe(0);
    expect(status()).toEqual({ program: "claude", waiting: true });
    await limits.prepareTurn(agent, idle);
    expect(status()).toMatchObject({ limit: 250_000 });
    expect(status()).not.toHaveProperty("waiting");
  });

  test("lets the prompt through when the number cannot be read", async () => {
    limits.workspaceMetadata = async () => {
      throw new Error("no registry");
    };
    await expect(limits.prepareTurn(agent, idle)).resolves.toBeUndefined();
    expect(restarts).toBe(0);
  });
});

test("keeps the prompt of its own compaction out of the chat, but not the user's", () => {
  const prompt = { type: "user_message", text: "/compact" } as const;
  expect(limits.isOwnPrompt("a", prompt)).toBe(false);
  limits.startQuietly("a");
  expect(limits.isOwnPrompt("a", prompt)).toBe(true);
  expect(limits.isOwnPrompt("a", { ...prompt, clientMessageId: "typed" })).toBe(false);
  expect(limits.isOwnPrompt("a", { ...prompt, text: "go on" })).toBe(false);
  limits.endQuiet("a");
  expect(limits.isOwnPrompt("a", prompt)).toBe(false);
});

test("its own compaction says nothing about the agent's work, unless a prompt joins it", () => {
  const event = (type: "turn_started" | "turn_completed") =>
    ({ type, provider: "claude" }) as const;
  limits.startQuietly("a");
  limits.turnStarted(agent);
  expect(limits.isQuietTurn("a", event("turn_started"))).toBe(true);
  expect(limits.finishQuiet("a")).toBe(true);
  expect(limits.isQuietTurn("a", event("turn_completed"))).toBe(true);
  // The next turn is the agent's own, also one that no prompt started.
  limits.turnStarted(agent);
  expect(limits.isQuietTurn("a", event("turn_started"))).toBe(false);
  expect(limits.isQuietTurn("a", event("turn_completed"))).toBe(false);

  limits.startQuietly("a");
  limits.turnStarted(agent);
  limits.endQuiet("a");
  expect(limits.finishQuiet("a")).toBe(false);
  expect(limits.isQuietTurn("a", event("turn_completed"))).toBe(false);
});

test("measures usage by where the chat compacts", async () => {
  const usage = { contextWindowUsedTokens: 100_000, contextWindowMaxTokens: 1_000_000 };
  const measured = (max = 1_000_000) =>
    limits.measured(agent, {
      type: "usage_updated",
      provider: "claude",
      usage: { ...usage, contextWindowMaxTokens: max },
    });
  expect(measured()).toMatchObject({ usage });
  await limits.prepareTurn(agent, idle);
  expect(measured()).toMatchObject({ usage: { contextWindowMaxTokens: 250_000 } });
  expect(measured(200_000)).toMatchObject({ usage: { contextWindowMaxTokens: 200_000 } });
  agent.labels = { [COMPACT_AT_LABEL]: "none" };
  await limits.prepareTurn(agent, idle);
  expect(measured()).toMatchObject({ usage: { contextWindowMaxTokens: 367_000 } });
});

test("outranks the variable that outranks Claude's settings, and stays in its range", async () => {
  await session.setLimit(990_000);
  expect(session.settings()).toEqual({ autoCompactWindow: 1_000_000 });
  expect(session.environment({})).toEqual({});
  expect(session.environment({ [CLAUDE_WINDOW_ENV]: "500k" })).toEqual({
    [CLAUDE_WINDOW_ENV]: "1000000",
  });
});
