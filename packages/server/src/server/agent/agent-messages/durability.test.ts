import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { createTestLogger } from "../../../test-utils/test-logger.js";
import { openDaemonDatabase, type DaemonDatabase } from "../../database/index.js";
import { AgentTurnStartRejectedError } from "../agent-prompt.js";
import type { AgentPromptInput, AgentTimelineItem } from "../agent-sdk-types.js";
import {
  agentMessageQueueSchema,
  ypaseoAgentMessageQueueBatchableSchema,
  createAgentMessageDelivery,
  createSqliteAgentMessageQueueStore,
  MAX_AGENT_QUEUE_DEPTH,
  projectAgentMessages,
  type AgentMessageDelivery,
  type AgentMessageQueueStore,
} from "./index.js";

const peer = { kind: "agent-message" as const, agentId: "worker" };

async function createHome(): Promise<string> {
  const paseoHome = await mkdtemp(join(tmpdir(), "paseo-queue-durability-"));
  onTestFinished(() => rm(paseoHome, { recursive: true, force: true }));
  return paseoHome;
}

const openDatabases: DaemonDatabase[] = [];

function openQueueDatabase(paseoHome: string): DaemonDatabase {
  const database = openDaemonDatabase({
    path: join(paseoHome, "paseo.db"),
    modules: [agentMessageQueueSchema, ypaseoAgentMessageQueueBatchableSchema],
    logger: createTestLogger(),
  });
  openDatabases.push(database);
  onTestFinished(() => {
    database.close();
    const index = openDatabases.indexOf(database);
    if (index >= 0) openDatabases.splice(index, 1);
  });
  return database;
}

interface DaemonOptions {
  running?: boolean;
  /** The provider takes the prompt and the daemon dies before hearing back. */
  neverAnswers?: boolean;
  refuseStart?: () => boolean;
  history?: Record<string, AgentTimelineItem[]>;
  status?: Record<string, "active" | "archived" | "deleted">;
  /** The provider's out-of-band offer, for instance one that cannot load the recipient. */
  outOfBand?: () => Promise<boolean>;
}

/** The real store, with a way to wait until every write the delivery asked for has finished. */
function trackWrites(store: AgentMessageQueueStore) {
  let started = 0;
  const inFlight = new Set<Promise<unknown>>();
  const tracked = new Proxy(store, {
    get: (target, name: keyof AgentMessageQueueStore) => {
      const operation = target[name] as (...args: unknown[]) => Promise<unknown>;
      return (...args: unknown[]) => {
        const result = operation.apply(target, args);
        started++;
        inFlight.add(result);
        void result.finally(() => inFlight.delete(result)).catch(() => undefined);
        return result;
      };
    },
  });
  /** Done once nothing is in flight and nothing new started for a few turns of the event loop. */
  async function settle(): Promise<void> {
    for (let quiet = 0, seen = started; quiet < 5; ) {
      await Promise.allSettled(inFlight);
      await new Promise((resolve) => setTimeout(resolve, 2));
      quiet = inFlight.size === 0 && seen === started ? quiet + 1 : 0;
      seen = started;
    }
  }
  return { store: tracked, settle };
}

/** One daemon process over `paseo.db` in `paseoHome`. Open another to restart it. */
function openDaemon(paseoHome: string, options: DaemonOptions = {}) {
  const database = openQueueDatabase(paseoHome);
  const { store, settle } = trackWrites(createSqliteAgentMessageQueueStore(database));
  const sent: Array<{ ids: readonly string[]; behavior: string; prompt: AgentPromptInput }> = [];
  const withdrawn: string[] = [];
  const errors: unknown[] = [];
  const heldReports: Array<{ ids: string[]; error: unknown }> = [];
  let offers = 0;
  const timers = new Set<() => void>();
  const settleListeners = new Set<(recipientId: string) => void>();
  const stopListeners = new Set<(recipientId: string) => void>();
  let running = options.running ?? false;
  const delivery = createAgentMessageDelivery({
    store,
    paseoHome,
    schedule: (_delayMs, callback) => {
      timers.add(callback);
      return () => timers.delete(callback);
    },
    isRunning: () => running,
    subscribe: (listener) => {
      settleListeners.add(listener);
      return () => settleListeners.delete(listener);
    },
    onStop: (listener) => {
      stopListeners.add(listener);
      return () => stopListeners.delete(listener);
    },
    recipientStatus: async (recipientId) => options.status?.[recipientId] ?? "active",
    readHistory: async (recipientId) => options.history?.[recipientId] ?? [],
    dispatch: async (request) => {
      if (!request.admit()) throw new Error("The prompt was not admitted");
      if (options.refuseStart?.()) throw new AgentTurnStartRejectedError("no turn");
      sent.push({
        ids: request.messageIds,
        behavior: request.activeTurnBehavior,
        prompt: request.prompt,
      });
      if (options.neverAnswers) await new Promise<never>(() => {});
      running = true;
      return "turn_started";
    },
    ...(options.outOfBand
      ? {
          tryRunOutOfBand: async () => {
            offers++;
            return options.outOfBand!();
          },
        }
      : {}),
    onError: (error) => {
      errors.push(error);
    },
    onHeld: (_recipientId, messages, error) => {
      heldReports.push({ ids: messages.map((message) => message.id), error });
    },
  });
  delivery.onWithdrawn(({ id }) => {
    withdrawn.push(id);
  });
  return {
    delivery,
    store,
    errors,
    heldReports,
    offers: () => offers,
    sent,
    withdrawn,
    settle,
    ids: () => sent.map((dispatch) => dispatch.ids),
    saved: async (recipientId: string) =>
      (await store.listByRecipient(recipientId)).map(({ id, state, held }) => ({
        id,
        state,
        held,
      })),
    /** Every scheduled quiet window and retry comes due. */
    async tick() {
      const due = Array.from(timers);
      timers.clear();
      for (const callback of due) callback();
      await settle();
    },
    async stop() {
      for (const listener of stopListeners) listener("parent");
      running = false;
      await settle();
    },
    /** The turn ends without the recipient telling the queue yet (its quiet window is open). */
    setRunning(value: boolean) {
      running = value;
    },
    async endTurn() {
      running = false;
      for (const listener of settleListeners) listener("parent");
      await settle();
    },
  };
}

function queue(
  delivery: AgentMessageDelivery,
  messageId: string,
  extra: Partial<Parameters<AgentMessageDelivery["enqueue"]>[0]> = {},
) {
  return delivery.enqueue({
    recipientId: "parent",
    messageId,
    source: peer,
    text: messageId,
    ...extra,
  });
}

test("admission refuses an empty message and a full queue, and saves neither", async () => {
  const daemon = openDaemon(await createHome(), { running: true });
  await expect(queue(daemon.delivery, "empty", { text: "  " })).rejects.toThrow("empty");
  expect(await daemon.saved("parent")).toEqual([]);

  for (let index = 0; index < MAX_AGENT_QUEUE_DEPTH; index++)
    await queue(daemon.delivery, `m${index}`);
  await expect(queue(daemon.delivery, "overflow")).rejects.toThrow(
    `already has ${MAX_AGENT_QUEUE_DEPTH} queued messages`,
  );
  expect(await daemon.saved("parent")).toHaveLength(MAX_AGENT_QUEUE_DEPTH);
  await daemon.delivery.close();
});

test("a retried admission is the same message, and a reused id for another request is refused", async () => {
  const home = await createHome();
  const first = openDaemon(home, { running: true });
  await queue(first.delivery, "report", { fingerprint: "a" });
  await queue(first.delivery, "report", { fingerprint: "a" });
  await expect(queue(first.delivery, "report", { fingerprint: "b" })).rejects.toThrow(
    "agent_request_key_conflict",
  );
  await first.delivery.close();

  const second = openDaemon(home, { running: true });
  await second.delivery.start();
  await queue(second.delivery, "report", { fingerprint: "a" });
  await expect(queue(second.delivery, "report", { fingerprint: "b" })).rejects.toThrow(
    "agent_request_key_conflict",
  );
  expect(await second.saved("parent")).toMatchObject([{ id: "report" }]);
  await second.endTurn();
  expect(second.ids()).toEqual([["report"]]);
  await second.delivery.close();
});

test("a dispatch the crash interrupted is removed if the history shows it, and sent again if not", async () => {
  const home = await createHome();
  const crashed = openDaemon(home, { neverAnswers: true });
  await queue(crashed.delivery, "seen", { recipientId: "received", activeTurnBehavior: "steer" });
  await queue(crashed.delivery, "unseen", { recipientId: "lost", activeTurnBehavior: "steer" });
  await crashed.settle();
  expect(await crashed.saved("received")).toMatchObject([{ id: "seen", state: "dispatching" }]);
  expect(await crashed.saved("lost")).toMatchObject([{ id: "unseen", state: "dispatching" }]);

  const received = crashed.sent.find((dispatch) => dispatch.ids[0] === "seen")!;
  const restarted = openDaemon(home, {
    history: {
      received: projectAgentMessages({ type: "user_message", text: String(received.prompt) }),
    },
  });
  await restarted.delivery.start();
  await restarted.settle();
  await restarted.tick();

  expect(restarted.ids()).toEqual([["unseen"]]);
  expect(await restarted.saved("received")).toEqual([]);
  expect(await restarted.saved("lost")).toEqual([]);
  await restarted.delivery.close();
});

test("a person's lone prompt counts as received when the history ends with its exact text", async () => {
  const home = await createHome();
  const crashed = openDaemon(home, { neverAnswers: true });
  await queue(crashed.delivery, "decision", { source: undefined, text: "Approve D4" });
  await crashed.settle();

  const restarted = openDaemon(home, {
    history: { parent: [{ type: "user_message", text: "Approve D4" }] },
  });
  await restarted.delivery.start();
  await restarted.settle();
  await restarted.tick();

  expect(restarted.ids()).toEqual([]);
  expect(await restarted.saved("parent")).toEqual([]);
  await restarted.delivery.close();
});

test("a queued message survives a restart and waits for the recipient's restart resume", async () => {
  const home = await createHome();
  const first = openDaemon(home, { running: true });
  await queue(first.delivery, "report");
  await first.delivery.close();

  const second = openDaemon(home);
  let resumed!: () => void;
  const resume = new Promise<void>((resolve) => {
    resumed = resolve;
  });
  await second.delivery.start({ waitForResume: () => resume });
  await second.tick();
  await second.endTurn();
  expect(second.ids()).toEqual([]);
  expect(second.delivery.hasPending("parent")).toBe(true);

  resumed();
  await second.settle();
  expect(second.ids()).toEqual([["report"]]);
  expect(await second.saved("parent")).toEqual([]);
  await second.delivery.close();
});

test("Stop holds the queue across a restart until it is promoted", async () => {
  const home = await createHome();
  const first = openDaemon(home, { running: true });
  await queue(first.delivery, "one");
  await queue(first.delivery, "two", { activeTurnBehavior: "queue" });
  await first.stop();
  await first.delivery.close();
  expect(await first.saved("parent")).toEqual([
    { id: "one", state: "queued", held: true },
    { id: "two", state: "queued", held: true },
  ]);

  const second = openDaemon(home);
  await second.delivery.start();
  await second.tick();
  await second.endTurn();
  expect(second.ids()).toEqual([]);
  expect(await second.delivery.list("parent")).toMatchObject({
    held: true,
    items: [{ id: "one" }, { id: "two" }],
  });

  await expect(second.delivery.promote("parent", "two", "steer")).resolves.toBe("promoted");
  await second.settle();
  expect(second.sent).toMatchObject([{ ids: ["one", "two"], behavior: "steer" }]);
  await second.delivery.close();
});

test("a prompt sent after a restart runs alone, clears the hold, and delivers held messages after the turn ends", async () => {
  const home = await createHome();
  const first = openDaemon(home, { running: true });
  await queue(first.delivery, "held");
  await first.stop();
  await first.delivery.close();

  let prompt: AgentPromptInput = "";
  const second = openDaemon(home, { running: true });
  await second.delivery.start();
  await second.delivery.sendDirect(
    { recipientId: "parent", prompt: "continue", messageId: "next" },
    async (joined) => {
      prompt = joined.prompt;
      return { disposition: "turn_started" as const, started: Promise.resolve() };
    },
  );
  await second.settle();
  expect(prompt).toBe("continue");
  expect(await second.saved("parent")).toEqual([{ id: "held", state: "queued", held: false }]);
  expect(second.ids()).toEqual([]);

  await second.endTurn();
  expect(second.ids()).toEqual([["held"]]);
  expect(await second.saved("parent")).toEqual([]);
  await second.delivery.close();
});

// YPaseo fork: see YPASEO.md (Gather).
test("promoting a batchable message sends its whole batch, and leaves the rest queued", async () => {
  const daemon = openDaemon(await createHome(), { running: true });
  await queue(daemon.delivery, "one");
  await daemon.delivery.enqueue({
    recipientId: "parent",
    messageId: "own",
    text: "own",
    activeTurnBehavior: "queue",
  });
  await queue(daemon.delivery, "two");
  await queue(daemon.delivery, "three");

  await expect(daemon.delivery.promote("parent", "two", "interrupt")).resolves.toBe("promoted");
  await daemon.settle();

  expect(daemon.sent).toMatchObject([{ ids: ["one", "two", "three"], behavior: "interrupt" }]);
  expect(await daemon.saved("parent")).toMatchObject([{ id: "own", state: "queued" }]);
  await expect(daemon.delivery.promote("parent", "one", "steer")).resolves.toBe("not_found");
  await daemon.delivery.close();
});

// YPaseo fork: see YPASEO.md (queue-own-turn, Send now).
const person = { source: undefined, activeTurnBehavior: "queue" } as const;

test("Send now on a running agent starts that message alone; the ones ahead keep their order and turns", async () => {
  const daemon = openDaemon(await createHome(), { running: true });
  for (const id of ["p1", "p2", "p3"]) await queue(daemon.delivery, id, person);
  await daemon.tick();
  expect(daemon.ids()).toEqual([]);

  await expect(daemon.delivery.promote("parent", "p3", "steer")).resolves.toBe("promoted");
  await daemon.settle();
  expect(daemon.ids()).toEqual([["p3"]]);
  expect(await daemon.saved("parent")).toEqual([
    { id: "p1", state: "queued", held: false },
    { id: "p2", state: "queued", held: false },
  ]);

  await daemon.endTurn();
  await daemon.tick();
  expect(daemon.ids()).toEqual([["p3"], ["p1"]]);
  await daemon.endTurn();
  await daemon.tick();
  expect(daemon.ids()).toEqual([["p3"], ["p1"], ["p2"]]);
  await daemon.delivery.close();
});

test("Send now on an idle agent starts that message alone, ahead of the ones queued before it", async () => {
  const daemon = openDaemon(await createHome(), { running: true });
  for (const id of ["p1", "p2", "p3"]) await queue(daemon.delivery, id, person);
  daemon.setRunning(false);

  await daemon.delivery.promote("parent", "p3", "steer");
  await daemon.settle();
  expect(daemon.ids()).toEqual([["p3"]]);

  await daemon.endTurn();
  await daemon.tick();
  await daemon.endTurn();
  await daemon.tick();
  expect(daemon.ids()).toEqual([["p3"], ["p1"], ["p2"]]);
  await daemon.delivery.close();
});

test("Send now on a batchable message takes the batchable head of the queue up to the first that is not", async () => {
  const daemon = openDaemon(await createHome(), { running: true });
  await queue(daemon.delivery, "n1");
  await queue(daemon.delivery, "n2");
  await queue(daemon.delivery, "p1", person);
  await queue(daemon.delivery, "n3");

  await daemon.delivery.promote("parent", "n3", "steer");
  await daemon.settle();
  expect(daemon.ids()).toEqual([["n1", "n2", "n3"]]);
  expect(await daemon.saved("parent")).toMatchObject([{ id: "p1", state: "queued" }]);
  await daemon.delivery.close();
});

test("Send now on a held message sends it and leaves the other held messages held", async () => {
  const daemon = openDaemon(await createHome(), { running: true });
  for (const id of ["p1", "p2", "p3"]) await queue(daemon.delivery, id, person);
  await daemon.stop();

  await daemon.delivery.promote("parent", "p2", "steer");
  await daemon.settle();
  expect(daemon.ids()).toEqual([["p2"]]);
  await daemon.endTurn();
  await daemon.tick();
  expect(daemon.ids()).toEqual([["p2"]]);
  expect(await daemon.delivery.list("parent")).toMatchObject({
    held: true,
    items: [
      { id: "p1", held: true },
      { id: "p3", held: true },
    ],
  });

  await daemon.delivery.resume("parent");
  await daemon.settle();
  await daemon.endTurn();
  await daemon.tick();
  expect(daemon.ids()).toEqual([["p2"], ["p1"], ["p3"]]);
  await daemon.delivery.close();
});

test("a withdrawn message is never sent, in this daemon or after a restart", async () => {
  const home = await createHome();
  const first = openDaemon(home, { running: true });
  const live = await queue(first.delivery, "live");
  await queue(first.delivery, "restored");
  await queue(first.delivery, "kept");
  const changes: string[] = [];
  first.delivery.onChange((recipientId) => changes.push(recipientId));

  await expect(first.delivery.withdraw("parent", "live")).resolves.toMatchObject({
    status: "withdrawn",
  });
  await expect(live.dispatched).rejects.toMatchObject({ name: "AbortError" });
  expect(first.withdrawn).toEqual(["live"]);
  expect(changes).toContain("parent");
  await first.delivery.close();

  const second = openDaemon(home, { running: true });
  await second.delivery.start();
  await expect(second.delivery.withdraw("parent", "restored")).resolves.toMatchObject({
    status: "withdrawn",
  });
  expect(second.withdrawn).toEqual(["restored"]);
  await second.endTurn();
  expect(second.ids()).toEqual([["kept"]]);
  await second.delivery.close();
});

test("a message the provider is receiving can no longer be withdrawn or promoted", async () => {
  const daemon = openDaemon(await createHome(), { neverAnswers: true });
  await queue(daemon.delivery, "going", { activeTurnBehavior: "steer" });
  await daemon.settle();

  await expect(daemon.delivery.withdraw("parent", "going")).resolves.toEqual({
    status: "already_dispatching",
  });
  await expect(daemon.delivery.promote("parent", "going", "interrupt")).resolves.toBe(
    "already_dispatching",
  );
  expect(daemon.withdrawn).toEqual([]);
});

test("clearing a recipient drops its queue and rejects whoever is waiting on it", async () => {
  const daemon = openDaemon(await createHome(), { running: true });
  const receipt = await queue(daemon.delivery, "report");
  await queue(daemon.delivery, "other", { recipientId: "sibling" });

  await daemon.delivery.clearRecipient("parent");

  await expect(receipt.dispatched).rejects.toMatchObject({ name: "AbortError" });
  expect(daemon.withdrawn).toEqual(["report"]);
  expect(daemon.delivery.hasPending("parent")).toBe(false);
  expect(await daemon.saved("parent")).toEqual([]);
  expect(await daemon.saved("sibling")).toMatchObject([{ id: "other" }]);
  await daemon.delivery.close();
});

test("startup drops what a deleted agent, or an archived one it may not reopen, had queued", async () => {
  const home = await createHome();
  const first = openDaemon(home, { running: true });
  await queue(first.delivery, "gone", { recipientId: "deleted" });
  await queue(first.delivery, "silent", { recipientId: "archived", unarchive: false });
  await queue(first.delivery, "reopens", { recipientId: "archived" });
  await first.delivery.close();

  const second = openDaemon(home, {
    running: true,
    status: { deleted: "deleted", archived: "archived" },
  });
  await second.delivery.start();

  expect(second.withdrawn.sort()).toEqual(["gone", "silent"]);
  expect(await second.saved("deleted")).toEqual([]);
  expect(await second.saved("archived")).toMatchObject([{ id: "reopens" }]);
  await second.delivery.close();
});

test("resume clears the durable hold and waits for normal dispatch after restart", async () => {
  const home = await createHome();
  const first = openDaemon(home, { running: true });
  await queue(first.delivery, "head");
  await first.stop();
  expect(await first.saved("parent")).toEqual([{ id: "head", state: "queued", held: true }]);
  await first.delivery.close();

  const busy = openDaemon(home, { running: true });
  await busy.delivery.start();
  expect(await busy.delivery.resume("parent")).toBe(true);
  expect(await busy.delivery.resume("parent")).toBe(false);
  await busy.tick();
  expect(busy.ids()).toEqual([]);
  expect(await busy.saved("parent")).toEqual([{ id: "head", state: "queued", held: false }]);
  await busy.delivery.close();

  const idle = openDaemon(home);
  await idle.delivery.start();
  await idle.settle();
  expect(idle.ids()).toEqual([["head"]]);
  expect(await idle.saved("parent")).toEqual([]);
  await idle.delivery.close();
});

test("a provider that refuses to start the turn leaves the queue held, not retried", async () => {
  let refuse = true;
  const daemon = openDaemon(await createHome(), { refuseStart: () => refuse });
  const receipt = await queue(daemon.delivery, "report", { activeTurnBehavior: "steer" });
  await daemon.settle();
  await daemon.tick();
  await daemon.endTurn();

  expect(await daemon.saved("parent")).toEqual([{ id: "report", state: "queued", held: true }]);
  expect(daemon.errors).toHaveLength(1);
  // A caller waiting for the recipient is not left waiting for a held message.
  await daemon.delivery.waitForDispatch("parent", new AbortController().signal);

  refuse = false;
  await daemon.delivery.promote("parent", "report", "steer");
  await expect(receipt.dispatched).resolves.toBe("turn_started");
  await daemon.delivery.close();
});

// YPaseo fork: see YPASEO.md (unloaded agents).
const cannotLoad = async (): Promise<boolean> => {
  throw new Error("The agent could not be loaded");
};

test("a person's message is held, not dropped, when the agent cannot be loaded for it", async () => {
  const daemon = openDaemon(await createHome(), { outOfBand: cannotLoad });
  const receipt = await queue(daemon.delivery, "note", {
    source: undefined,
    activeTurnBehavior: "interrupt",
  });
  let settled = false;
  void receipt.dispatched.then(
    () => (settled = true),
    () => (settled = true),
  );
  await daemon.settle();
  await daemon.tick();
  await daemon.endTurn();

  expect(await daemon.saved("parent")).toEqual([{ id: "note", state: "queued", held: true }]);
  expect(await daemon.delivery.list("parent")).toMatchObject({ held: true });
  expect(daemon.heldReports).toMatchObject([{ ids: ["note"] }]);
  // The hold cleared its urgency: it is not offered again.
  expect(daemon.offers()).toBe(1);
  expect(daemon.ids()).toEqual([]);
  expect(settled).toBe(false);

  await expect(daemon.delivery.resume("parent")).resolves.toBe(true);
  await daemon.settle();
  await expect(receipt.dispatched).resolves.toBe("turn_started");
  expect(daemon.ids()).toEqual([["note"]]);
  expect(daemon.offers()).toBe(1);
  expect(daemon.heldReports).toHaveLength(1);
  await daemon.delivery.close();
});

test("a person's urgent message restored after a restart is held when the agent cannot be loaded", async () => {
  const home = await createHome();
  const first = openDaemon(home);
  await first.store.enqueue({
    id: "note",
    recipientId: "parent",
    enqueuedAt: new Date().toISOString(),
    text: "note",
    attachments: [],
    source: null,
    batchable: false,
    unarchive: false,
    clearPendingPermissions: false,
    urgency: "interrupt",
    held: false,
  });
  await first.delivery.close();

  let loads = false;
  const second = openDaemon(home, { outOfBand: async () => (loads ? false : cannotLoad()) });
  await second.delivery.start();
  await second.settle();
  await second.tick();

  expect(second.offers()).toBe(1);
  expect(await second.saved("parent")).toEqual([{ id: "note", state: "queued", held: true }]);
  expect(second.heldReports).toMatchObject([{ ids: ["note"] }]);
  expect(second.ids()).toEqual([]);

  // Send now tries once more; the agent loads this time and the message runs.
  loads = true;
  await second.delivery.promote("parent", "note", "steer");
  await second.settle();
  expect(second.ids()).toEqual([["note"]]);
  expect(second.offers()).toBe(2);
  await second.delivery.close();
});

test("an agent's message is still discarded, with a rejected receipt, when the agent cannot be loaded", async () => {
  const daemon = openDaemon(await createHome(), { outOfBand: cannotLoad });
  const receipt = await queue(daemon.delivery, "report", { activeTurnBehavior: "interrupt" });
  await expect(receipt.dispatched).rejects.toThrow("could not be loaded");
  await daemon.settle();
  expect(await daemon.saved("parent")).toEqual([]);
  expect(daemon.heldReports).toEqual([]);
  expect(daemon.ids()).toEqual([]);
  await daemon.delivery.close();
});

test("a message that cannot be read is dropped instead of blocking the ones behind it", async () => {
  const daemon = openDaemon(await createHome(), { running: true });
  const broken = await queue(daemon.delivery, "broken", {
    attachments: [
      {
        type: "uploaded_file",
        role: "image",
        id: "upload_missing",
        fileName: "missing.png",
        mimeType: "image/png",
        size: 1,
        path: "/nowhere/missing.png",
      },
    ],
  });
  await queue(daemon.delivery, "fine");

  await daemon.endTurn();
  await daemon.tick();

  await expect(broken.dispatched).rejects.toThrow("Uploaded image");
  expect(daemon.ids()).toEqual([["fine"]]);
  expect(await daemon.saved("parent")).toEqual([]);
  await daemon.delivery.close();
});

// YPaseo fork: see YPASEO.md (queue-own-turn).
test("an interrupt that goes alone leaves the queued message saved for the turn after a restart", async () => {
  const home = await createHome();
  const first = openDaemon(home, { running: true });
  const planned = await queue(first.delivery, "plan-1", {
    sessionMode: "plan",
    activeTurnBehavior: "queue",
  });
  const direct = await queue(first.delivery, "direct-1", {
    sessionMode: "bypassPermissions",
    activeTurnBehavior: "interrupt",
  });
  await expect(direct.dispatched).resolves.toBe("turn_started");
  await first.settle();

  expect(first.sent.map(({ ids }) => ids)).toEqual([["direct-1"]]);
  expect(await first.delivery.list("parent")).toMatchObject({
    held: false,
    items: [{ id: "plan-1", urgency: null, batchable: true, state: "queued" }],
  });
  void planned.dispatched.catch(() => undefined);
  await first.delivery.close();

  // After restart while the interrupt's turn is running, plan-1 waits for that turn to end.
  await expect(access(join(home, "agent-queues"))).rejects.toMatchObject({ code: "ENOENT" });
  const second = openDaemon(home, { running: true });
  await second.delivery.start();
  await second.settle();
  expect(second.sent).toEqual([]);

  await second.endTurn();
  expect(second.sent.map(({ ids }) => ids)).toEqual([["plan-1"]]);
  await second.delivery.close();
});

// YPaseo fork: see YPASEO.md (queue-batch-ui).
const ownTurn = (id: string) => ({
  recipientId: "parent",
  messageId: id,
  text: id,
  activeTurnBehavior: "queue" as const,
});

test("a message that is not batchable, moved above the batch, runs first in its own turn", async () => {
  const daemon = openDaemon(await createHome(), { running: true });
  await queue(daemon.delivery, "a");
  await daemon.delivery.enqueue(ownTurn("own"));
  await queue(daemon.delivery, "c");

  await expect(daemon.delivery.move("parent", "own", "up", "message")).resolves.toBe("edited");
  await expect(daemon.delivery.move("parent", "own", "up", "message")).resolves.toBe("at_edge");
  expect((await daemon.saved("parent")).map(({ id }) => id)).toEqual(["own", "a", "c"]);

  await daemon.endTurn();
  await daemon.endTurn();
  expect(daemon.ids()).toEqual([["own"], ["a", "c"]]);
  await daemon.delivery.close();
});

test("moving the batch up puts it before the message it passed, as a whole", async () => {
  const daemon = openDaemon(await createHome(), { running: true });
  await daemon.delivery.enqueue(ownTurn("own"));
  await queue(daemon.delivery, "a");
  await queue(daemon.delivery, "c");

  await expect(daemon.delivery.move("parent", "c", "up", "turn")).resolves.toBe("edited");
  await expect(daemon.delivery.move("parent", "a", "up", "turn")).resolves.toBe("at_edge");
  await expect(daemon.delivery.move("parent", "c", "up", "message")).resolves.toBe("edited");
  expect((await daemon.saved("parent")).map(({ id }) => id)).toEqual(["c", "a", "own"]);

  await daemon.endTurn();
  await daemon.endTurn();
  expect(daemon.ids()).toEqual([["c", "a"], ["own"]]);
  await daemon.delivery.close();
});

test("making a message batchable sends it with the batch; the toggle survives a restart", async () => {
  const home = await createHome();
  const first = openDaemon(home, { running: true });
  await queue(first.delivery, "a");
  await first.delivery.enqueue(ownTurn("own"));
  await queue(first.delivery, "c", { batchable: false });
  await expect(first.delivery.setBatchable("parent", "own", true)).resolves.toBe("edited");
  await expect(first.delivery.setBatchable("parent", "missing", true)).resolves.toBe("not_found");
  await first.settle();
  await first.delivery.close();

  const second = openDaemon(home);
  await second.delivery.start();
  await second.settle();
  expect(second.ids()).toEqual([["a", "own"]]);
  await second.endTurn();
  expect(second.ids()).toEqual([["a", "own"], ["c"]]);
  await second.delivery.close();
});

test("edits are refused once a message is dispatching", async () => {
  const daemon = openDaemon(await createHome(), { running: false, neverAnswers: true });
  await queue(daemon.delivery, "a");
  await daemon.tick();
  expect(daemon.ids()).toEqual([["a"]]);
  await expect(daemon.delivery.setBatchable("parent", "a", false)).resolves.toBe(
    "already_dispatching",
  );
  await expect(daemon.delivery.move("parent", "a", "down", "message")).resolves.toBe(
    "already_dispatching",
  );
});
