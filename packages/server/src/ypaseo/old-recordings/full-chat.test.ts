// YPaseo fork: see YPASEO.md (old recordings). What a person's send meets on a running host.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import type { AgentPromptInput, AgentSession } from "../../server/agent/agent-sdk-types.js";
import { DaemonClient } from "../../server/test-utils/daemon-client.js";
import { createTestAgentClient } from "../../server/test-utils/fake-agent-client.js";
import { createTestPaseoDaemon } from "../../server/test-utils/paseo-daemon.js";
import { createTempDir, removeTempDir } from "../../test-utils/temp-dir.js";

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
});

const hasSound = (prompt: AgentPromptInput) =>
  Array.isArray(prompt) && prompt.some(({ type }) => type === "audio");

test("a recording the running reply has no room for waits, and the notice is no part of that reply", async () => {
  const root = await createTempDir("full-chat-", { cleanup: "manual" });
  cleanups.push(() => removeTempDir(root));
  const turns: AgentPromptInput[] = [];
  const steered: AgentPromptInput[] = [];
  let endReply!: () => void;
  const replyEnds = new Promise<void>((resolve) => (endReply = resolve));
  const codex = createTestAgentClient("codex", {
    onStartTurn: (prompt) => turns.push(prompt),
    beforeTurnComplete: async (prompt) => {
      if (!hasSound(prompt)) await replyEnds;
    },
    steerActiveTurn: async (prompt) => {
      steered.push(prompt);
      return { status: "accepted" };
    },
  });
  const create = codex.createSession.bind(codex);
  codex.createSession = async (...args) => {
    const session: AgentSession = await create(...args);
    session.acceptsAudioInput = () => true;
    session.soundFits = async () => false;
    session.writeOutOldRecordings = async (_keep, prompt) =>
      hasSound(prompt) ? { swapped: 2, seconds: 0 } : null;
    return session;
  };
  const daemon = await createTestPaseoDaemon({
    agentClients: { codex },
    paseoHomeRoot: join(root, "home"),
    cleanup: false,
  });
  cleanups.push(() => daemon.close());
  const client = new DaemonClient({ url: `ws://127.0.0.1:${daemon.port}/ws` });
  cleanups.push(() => client.close());
  cleanups.push(async () => endReply());
  await client.connect();
  const uploads = join(daemon.paseoHome, "uploads", "upload_a");
  await mkdir(uploads, { recursive: true });
  const path = join(uploads, "note.wav");
  await writeFile(path, "RIFF");

  const agent = await client.createAgent({ provider: "codex", cwd: root });
  await client.sendAgentMessage(agent.id, "a long reply", { messageId: "first" });
  const sendVoice = () =>
    client.sendAgentMessage(agent.id, "", {
      messageId: "voice",
      activeTurnBehavior: "steer",
      attachments: [
        {
          type: "uploaded_file",
          id: "upload_a",
          fileName: "note.wav",
          mimeType: "audio/wav",
          size: 4,
          path,
          role: "audio",
        },
      ],
    });
  const queued = { deliveryStatus: "queued", messageId: "voice", activeTurnBehavior: "queue" };
  expect(await sendVoice()).toMatchObject(queued);
  // An app that did not hear the answer sends it again.
  expect(await sendVoice()).toMatchObject(queued);
  expect(turns).toHaveLength(1);

  endReply();
  await expect.poll(() => turns.length, { timeout: 5_000 }).toBe(2);
  expect(turns.map(hasSound)).toEqual([false, true]);
  expect(steered).toEqual([]);
  await client.waitForFinish(agent.id);
  const rows = (await client.fetchAgentTimeline(agent.id, { limit: 100 })).entries;
  const notice = rows.findIndex(({ item }) => item.type === "notification");
  expect(rows[notice]?.item).toMatchObject({ message: expect.stringContaining("new ones") });
  const [before, own, after] = rows.slice(notice - 1, notice + 2).map(({ turnId }) => turnId);
  expect(new Set([before, own, after]).size).toBe(3);
  expect(before && own && after).toBeTruthy();
  const messages = rows.flatMap(({ item }) => (item.type === "user_message" ? item.messageId : []));
  expect(messages).toEqual(["first", "voice"]);
});
