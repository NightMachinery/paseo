import { afterEach, describe, expect, test } from "vitest";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import type { AgentSession, AgentStreamEvent } from "../agent/agent-sdk-types.js";
import { GenericACPAgentClient } from "../agent/providers/generic-acp-agent.js";
import { createTestLogger } from "../../test-utils/test-logger.js";
import {
  AGY_FULL_ACCESS_MODE_ID,
  createAgyFullAccessClient,
  readAgyFullAccessMarkerDir,
} from "./agy-full-access.js";

// An ACP peer that behaves like `agy acp` on modes: it lists default, accept-edits, auto and
// plan, and announces current_mode_update before answering each session/set_mode (or after it,
// with echoAfterReplyMs). Every
// set_mode call is logged with whether the agent's Full access marker existed at that moment.
const agyPeerScript = String.raw`
import { createInterface } from "node:readline";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
const scenario = JSON.parse(readFileSync(process.argv[2], "utf8"));
let current = scenario.startMode;
const modes = () => ({
  currentModeId: current,
  availableModes: ["default", "accept-edits", "auto", "plan"].map((id) => ({ id, name: id })),
});
const send = (message) => process.stdout.write(JSON.stringify(message) + "\n");
createInterface({ input: process.stdin }).on("line", (line) => {
  const request = JSON.parse(line);
  if (request.id === undefined) return;
  const reply = (result) => send({ jsonrpc: "2.0", id: request.id, result });
  switch (request.method) {
    case "initialize":
      reply({ protocolVersion: 1, agentCapabilities: { loadSession: true } });
      break;
    case "session/new":
      reply({ sessionId: "agy-session", modes: modes() });
      break;
    case "session/load":
      reply({ modes: modes() });
      break;
    case "session/set_mode":
      appendFileSync(process.argv[3], JSON.stringify({
        modeId: request.params.modeId,
        markerPresent: existsSync(scenario.marker),
      }) + "\n");
      current = request.params.modeId;
      const echo = { jsonrpc: "2.0", method: "session/update", params: {
        sessionId: "agy-session",
        update: { sessionUpdate: "current_mode_update", currentModeId: current },
      } };
      if (scenario.echoAfterReplyMs === undefined) {
        send(echo);
        reply({});
      } else {
        reply({});
        setTimeout(() => send(echo), scenario.echoAfterReplyMs);
      }
      break;
    default:
      send({ jsonrpc: "2.0", id: request.id, error: { code: -32601, message: request.method } });
  }
});
`;

const AGENT_ID = "0b6c1f8e-2b7a-4c55-9a51-6f1e2d3c4b5a";
const sessions: AgentSession[] = [];
let directory: string | undefined;

afterEach(async () => {
  try {
    await Promise.all(sessions.splice(0).map((session) => session.close()));
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
    directory = undefined;
  }
});

async function agyFixture(
  options: { startMode?: string; startupModeId?: string; echoAfterReplyMs?: number } = {},
) {
  const artifacts = path.resolve(".artifacts");
  await mkdir(artifacts, { recursive: true });
  directory = await mkdtemp(path.join(artifacts, "agy-full-access-"));
  const markerDir = path.join(directory, "full-access");
  const marker = path.join(markerDir, AGENT_ID);
  const script = path.join(directory, "peer.mjs");
  const scenario = path.join(directory, "scenario.json");
  const calls = path.join(directory, "calls.jsonl");
  await writeFile(script, agyPeerScript);
  await writeFile(calls, "");
  await writeFile(
    scenario,
    JSON.stringify({
      startMode: options.startMode ?? "default",
      marker,
      echoAfterReplyMs: options.echoAfterReplyMs,
    }),
  );
  const client = createAgyFullAccessClient(
    {
      logger: createTestLogger(),
      command: [process.execPath, script, scenario, calls],
      providerId: "agy-acp",
    },
    { fullAccessMarkerDir: markerDir },
  );
  if (!client) throw new Error("expected a Full access client");
  const cwd = directory;
  const open = async (startupModeId?: string) => {
    const session = await client.createSession(
      { provider: "acp", cwd, modeId: startupModeId },
      { agentId: AGENT_ID },
    );
    sessions.push(session);
    return session;
  };
  return {
    client,
    cwd,
    marker,
    open,
    session: await open(options.startupModeId),
    async calls(): Promise<Array<{ modeId: string; markerPresent: boolean }>> {
      const lines = (await readFile(calls, "utf8")).trim();
      return lines ? lines.split("\n").map((line) => JSON.parse(line)) : [];
    },
  };
}

function modeEvents(session: AgentSession): Array<string | null> {
  const seen: Array<string | null> = [];
  session.subscribe((event: AgentStreamEvent) => {
    if (event.type === "mode_changed") seen.push(event.currentModeId);
  });
  return seen;
}

describe("agy Full access mode", () => {
  test("is offered after agy's own modes", async () => {
    const { session } = await agyFixture();
    const modes = await session.getAvailableModes();
    expect(modes.map((mode) => mode.id)).toEqual([
      "default",
      "accept-edits",
      "auto",
      "plan",
      AGY_FULL_ACCESS_MODE_ID,
    ]);
    expect(modes.at(-1)?.label).toBe("Full access");
  });

  test("runs agy in default, writes the marker and survives agy's echo", async () => {
    const peer = await agyFixture({ startMode: "auto" });
    const events = modeEvents(peer.session);
    await peer.session.setMode(AGY_FULL_ACCESS_MODE_ID);
    expect(await peer.calls()).toEqual([{ modeId: "default", markerPresent: false }]);
    expect(existsSync(peer.marker)).toBe(true);
    expect(JSON.parse(await readFile(peer.marker, "utf8")).agentId).toBe(AGENT_ID);
    // Give agy's current_mode_update time to arrive if it was still queued.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await peer.session.getCurrentMode()).toBe(AGY_FULL_ACCESS_MODE_ID);
    expect(events.at(-1)).toBe(AGY_FULL_ACCESS_MODE_ID);
  });

  test("stays in Full access when agy's echo arrives after the reply", async () => {
    const peer = await agyFixture({ startMode: "auto", echoAfterReplyMs: 20 });
    const events = modeEvents(peer.session);
    await peer.session.setMode(AGY_FULL_ACCESS_MODE_ID);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await peer.session.getCurrentMode()).toBe(AGY_FULL_ACCESS_MODE_ID);
    expect(events).toEqual([AGY_FULL_ACCESS_MODE_ID, AGY_FULL_ACCESS_MODE_ID]);
    expect(existsSync(peer.marker)).toBe(true);
  });

  test("an agy switch to another mode ends Full access and its marker", async () => {
    const peer = await agyFixture({ echoAfterReplyMs: 20 });
    await peer.session.setMode(AGY_FULL_ACCESS_MODE_ID);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await peer.session.setMode("plan");
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await peer.session.getCurrentMode()).toBe("plan");
    expect(existsSync(peer.marker)).toBe(false);
  });

  test("removes the marker before agy switches to another mode", async () => {
    const peer = await agyFixture();
    await peer.session.setMode(AGY_FULL_ACCESS_MODE_ID);
    await peer.session.setMode("auto");
    expect(await peer.calls()).toEqual([
      { modeId: "default", markerPresent: false },
      { modeId: "auto", markerPresent: false },
    ]);
    expect(existsSync(peer.marker)).toBe(false);
    expect(await peer.session.getCurrentMode()).toBe("auto");
  });

  test("returns to Default without another agy call", async () => {
    const peer = await agyFixture();
    await peer.session.setMode(AGY_FULL_ACCESS_MODE_ID);
    const events = modeEvents(peer.session);
    await peer.session.setMode("default");
    expect(await peer.calls()).toEqual([{ modeId: "default", markerPresent: false }]);
    expect(existsSync(peer.marker)).toBe(false);
    expect(await peer.session.getCurrentMode()).toBe("default");
    expect(events).toEqual(["default"]);
  });

  test("starts in Full access when the agent is created with it", async () => {
    const peer = await agyFixture({ startMode: "auto", startupModeId: AGY_FULL_ACCESS_MODE_ID });
    expect(await peer.session.getCurrentMode()).toBe(AGY_FULL_ACCESS_MODE_ID);
    expect(await peer.calls()).toEqual([{ modeId: "default", markerPresent: false }]);
    expect(existsSync(peer.marker)).toBe(true);
  });

  test("closing the session removes the marker", async () => {
    const peer = await agyFixture();
    await peer.session.setMode(AGY_FULL_ACCESS_MODE_ID);
    await peer.session.close();
    expect(existsSync(peer.marker)).toBe(false);
  });

  test("a resumed agent reports Full access and gets its marker back", async () => {
    const peer = await agyFixture();
    await peer.session.setMode(AGY_FULL_ACCESS_MODE_ID);
    const handle = peer.session.describePersistence();
    expect(handle).not.toBeNull();
    await peer.session.close();
    expect(existsSync(peer.marker)).toBe(false);

    const resumed = await peer.client.resumeSession(
      handle!,
      { modeId: AGY_FULL_ACCESS_MODE_ID },
      { agentId: AGENT_ID },
    );
    sessions.push(resumed);
    expect(await resumed.getCurrentMode()).toBe(AGY_FULL_ACCESS_MODE_ID);
    expect((await resumed.getAvailableModes()).map((mode) => mode.id)).toContain(
      AGY_FULL_ACCESS_MODE_ID,
    );
    expect(existsSync(peer.marker)).toBe(true);
  });

  test("a leftover marker is removed when the agent resumes in another mode", async () => {
    const peer = await agyFixture();
    await mkdir(path.dirname(peer.marker), { recursive: true });
    await writeFile(peer.marker, "{}");
    const handle = peer.session.describePersistence();
    const resumed = await peer.client.resumeSession(
      handle!,
      { modeId: "auto" },
      { agentId: AGENT_ID },
    );
    sessions.push(resumed);
    expect(await resumed.getCurrentMode()).toBe("auto");
    expect(existsSync(peer.marker)).toBe(false);
  });
});

describe("agy Full access provider option", () => {
  test("needs an absolute marker directory", () => {
    expect(readAgyFullAccessMarkerDir({ fullAccessMarkerDir: "/state/full-access" })).toBe(
      "/state/full-access",
    );
    expect(readAgyFullAccessMarkerDir({ fullAccessMarkerDir: "state/full-access" })).toBeNull();
    expect(readAgyFullAccessMarkerDir({})).toBeNull();
    expect(readAgyFullAccessMarkerDir(undefined)).toBeNull();
  });

  test("leaves other ACP providers unchanged", () => {
    const options = { logger: createTestLogger(), command: ["agent"] as [string] };
    expect(createAgyFullAccessClient(options, { probeModelThinking: true })).toBeNull();
    expect(createAgyFullAccessClient(options, { fullAccessMarkerDir: "/x" })).toBeInstanceOf(
      GenericACPAgentClient,
    );
  });
});
