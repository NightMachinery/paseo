// YPaseo fork: see YPASEO.md (queue-batch-ui).
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { createTestLogger } from "../../../../test-utils/test-logger.js";
import { openDaemonDatabase, type DaemonDatabase } from "../../../database/index.js";
import {
  agentMessageQueueSchema,
  ypaseoAgentMessageQueueBatchableSchema,
  createMemoryAgentMessageQueueStore,
  createSqliteAgentMessageQueueStore,
  type AgentMessageQueueStore,
} from "../index.js";

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
});

async function sqliteStore(): Promise<{
  store: AgentMessageQueueStore;
  reopen: () => AgentMessageQueueStore;
}> {
  const home = await mkdtemp(join(tmpdir(), "paseo-queue-edits-"));
  const open = (): AgentMessageQueueStore => {
    const database: DaemonDatabase = openDaemonDatabase({
      path: join(home, "paseo.db"),
      modules: [agentMessageQueueSchema, ypaseoAgentMessageQueueBatchableSchema],
      logger: createTestLogger(),
    });
    cleanups.push(() => database.close());
    return createSqliteAgentMessageQueueStore(database);
  };
  cleanups.push(() => rm(home, { recursive: true, force: true }));
  return { store: open(), reopen: open };
}

async function fill(store: AgentMessageQueueStore, ids: string[]): Promise<void> {
  for (const id of ids)
    await store.enqueue({
      id,
      recipientId: "agent-1",
      enqueuedAt: "2026-12-19T10:00:00.000Z",
      text: id,
      attachments: [],
      source: null,
      batchable: false,
      unarchive: true,
      clearPendingPermissions: false,
      urgency: null,
      held: false,
    });
}

const order = async (store: AgentMessageQueueStore) =>
  (await store.listByRecipient("agent-1")).map(({ id }) => id);

describe.each([
  ["memory", async () => ({ store: createMemoryAgentMessageQueueStore(), reopen: null })],
  ["sqlite", sqliteStore],
] as const)("%s store edits", (_name, create) => {
  test("sets batchable on a queued message", async () => {
    const { store } = await create();
    await fill(store, ["a", "b"]);
    const result = await store.setBatchable("agent-1", "b", true);
    expect(result.status).toBe("edited");
    const saved = await store.listByRecipient("agent-1");
    expect(saved.map(({ id, batchable }) => [id, batchable])).toEqual([
      ["a", false],
      ["b", true],
    ]);
  });

  test("reorders queued messages within the positions they hold", async () => {
    const { store } = await create();
    await fill(store, ["a", "b", "c", "d"]);
    const before = (await store.listByRecipient("agent-1")).map(({ seq }) => seq);
    expect((await store.reorder("agent-1", ["d", "b", "a"])).status).toBe("edited");
    expect(await order(store)).toEqual(["d", "b", "c", "a"]);
    expect((await store.listByRecipient("agent-1")).map(({ seq }) => seq)).toEqual(before);
    await fill(store, ["e"]);
    expect(await order(store)).toEqual(["d", "b", "c", "a", "e"]);
  });

  test("refuses unknown and dispatching messages, and changes nothing", async () => {
    const { store } = await create();
    await fill(store, ["a", "b", "c"]);
    await store.markDispatching("agent-1", ["a"], "2026-12-19T10:00:01.000Z");
    expect(await store.setBatchable("agent-1", "a", true)).toEqual({
      status: "already_dispatching",
    });
    expect(await store.setBatchable("agent-1", "x", true)).toEqual({ status: "not_found" });
    expect(await store.reorder("agent-1", ["c", "a"])).toEqual({ status: "already_dispatching" });
    expect(await store.reorder("agent-1", ["c", "x"])).toEqual({ status: "not_found" });
    expect(await order(store)).toEqual(["a", "b", "c"]);
  });
});

test("a reordered sqlite queue keeps its order across a restart", async () => {
  const { store, reopen } = await sqliteStore();
  await fill(store, ["a", "b", "c"]);
  await store.reorder("agent-1", ["c", "a", "b"]);
  expect(await order(reopen())).toEqual(["c", "a", "b"]);
});
