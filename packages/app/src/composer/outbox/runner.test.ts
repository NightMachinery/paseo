import { vi } from "vitest";
import { afterEach, describe, expect, it } from "vitest";
import { DaemonConnectionError } from "@getpaseo/client/internal/daemon-client";
import type { ComposerSendClient, MessageSubmissionWriter } from "@/composer/actions";
import { submitAgentInput } from "@/composer/submit";
import { clearAsyncStorageStub } from "../../../test-stubs/async-storage";
import { createComposerOutbox } from "./delivery";
import type { OutboxEntry } from "./model";
import { startMessageOutboxRunner, type OutboxRunner, type OutboxRunnerHost } from "./runner";
import {
  hydrateMessageOutbox,
  recordOutboxEntry,
  resetMessageOutboxForTests,
  useMessageOutboxStore,
} from "./store";

interface Sent {
  agentId: string;
  text: string;
  messageId: string;
  activeTurnBehavior?: string;
}

/** A host whose answers the test decides, one per send. */
function fakeHost() {
  let online = true;
  const listeners = new Set<() => void>();
  const sent: Sent[] = [];
  const answers: Array<(sent: Sent) => Promise<unknown>> = [];
  const timeline: Array<{ kind: string; clientMessageId?: string; messageId?: string }> = [];
  const timelineListeners = new Set<() => void>();
  const client: ComposerSendClient = {
    sendAgentMessage: async (agentId, text, options) => {
      const record = {
        agentId,
        text,
        messageId: options.messageId,
        ...(options.activeTurnBehavior ? { activeTurnBehavior: options.activeTurnBehavior } : {}),
      };
      sent.push(record);
      const answer = answers.shift();
      return answer ? await answer(record) : {};
    },
    uploadFile: async () => ({ requestId: "r", file: null, error: "no uploads in this test" }),
    isRelayed: false,
    switchAgentProvider: vi.fn(),
    switchAgentProviderAndSendLegacy: vi.fn(),
    listAgentQueue: vi.fn(),
    getLastServerInfoMessage: () => null,
  };
  const submission: MessageSubmissionWriter = {
    begin: () => undefined,
    accept: () => undefined,
    reject: () => "rejected",
  };
  const host: OutboxRunnerHost = {
    getOnlineClient: () => (online ? client : null),
    subscribeConnections: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    createSubmission: () => submission,
    getTimelineItems: () => [[...timeline]],
    subscribeTimelines: (listener) => {
      timelineListeners.add(listener);
      return () => timelineListeners.delete(listener);
    },
  };
  return {
    host,
    client,
    sent,
    answers,
    setOnline(next: boolean) {
      online = next;
      for (const listener of listeners) listener();
    },
    showInTimeline(messageId: string) {
      timeline.push({ kind: "user_message", clientMessageId: messageId, messageId });
      for (const listener of timelineListeners) listener();
    },
  };
}

function disconnect(): Promise<never> {
  return Promise.reject(
    new DaemonConnectionError("Connection lost", "DAEMON_CONNECTION_LOST", { outcome: "unknown" }),
  );
}

function entries(): OutboxEntry[] {
  return Object.values(useMessageOutboxStore.getState().entries);
}

/** Lets promise chains (sends, settles, writes) run. */
async function flush(): Promise<void> {
  for (let index = 0; index < 20; index += 1) await Promise.resolve();
}

let runner: OutboxRunner | null = null;
const timers: Array<() => void> = [];

function start(host: OutboxRunnerHost): OutboxRunner {
  runner = startMessageOutboxRunner(host, {
    schedule: (callback) => {
      timers.push(callback);
      return timers.length;
    },
    cancel: () => undefined,
  });
  return runner;
}

afterEach(() => {
  runner?.stop();
  runner = null;
  timers.length = 0;
  resetMessageOutboxForTests();
  clearAsyncStorageStub();
});

function pending(messageId: string, createdAt: number, text = messageId): OutboxEntry {
  return {
    serverId: "server",
    agentId: "agent",
    messageId,
    text,
    wire: { images: [], attachments: [] },
    mode: { kind: "send", activeTurnBehavior: "steer" },
    createdAt,
    state: "pending",
  };
}

describe("message outbox runner", () => {
  it("keeps a message lost to a disconnect pending and resends it once, same id, on reconnect", async () => {
    const fake = fakeHost();
    await hydrateMessageOutbox();
    start(fake.host);

    // The composer's own send, through the outbox, loses its connection mid-send.
    fake.answers.push(() => disconnect());
    fake.setOnline(true);
    const result = await submitAgentInput({
      message: "hello",
      attachments: [],
      isAgentRunning: false,
      canSubmit: true,
      outbox: createComposerOutbox({
        serverId: "server",
        agentId: "agent",
        attachmentSubmitFormat: "forge",
        activeTurnBehavior: "interrupt",
        providerSwitchFor: () => null,
      }),
      queueMessage: async () => {
        throw new Error("not queued in this test");
      },
      submitMessage: async ({ message, messageId }) => {
        fake.setOnline(false);
        await fake.client.sendAgentMessage("agent", message, {
          messageId: messageId!,
          attachments: [],
        });
      },
      clearDraft: () => undefined,
      setUserInput: () => undefined,
      setAttachments: () => undefined,
      getDraftRevision: () => 0,
      setSendError: () => undefined,
      setIsProcessing: () => undefined,
    });
    await flush();

    expect(result).toBe("submitted");
    const [entry] = entries();
    expect(entry).toMatchObject({ text: "hello", state: "pending" });
    expect(fake.sent).toHaveLength(1);

    fake.setOnline(true);
    await flush();
    await runner!.idle();

    expect(fake.sent.map((item) => item.messageId)).toEqual([entry!.messageId, entry!.messageId]);
    expect(fake.sent[1]).toMatchObject({ text: "hello", activeTurnBehavior: "interrupt" });
    expect(entries()).toEqual([]);
  });

  it("sends entries saved by a previous run when the app starts, in order", async () => {
    await recordOutboxEntry(pending("b", 2));
    await recordOutboxEntry({ ...pending("a", 1), state: "sending" });
    resetMessageOutboxForTests();

    const fake = fakeHost();
    start(fake.host);
    await flush();
    await runner!.idle();
    await flush();
    await runner!.idle();

    expect(fake.sent.map((item) => item.messageId)).toEqual(["a", "b"]);
    expect(fake.sent[0]).toMatchObject({ activeTurnBehavior: "steer" });
    expect(entries()).toEqual([]);
  });

  it("never lets a later message overtake an earlier one still unproven", async () => {
    const fake = fakeHost();
    fake.setOnline(false);
    await recordOutboxEntry(pending("a", 1));
    await recordOutboxEntry(pending("b", 2));
    start(fake.host);
    await flush();

    fake.answers.push(() => disconnect());
    fake.setOnline(true);
    await flush();
    await runner!.idle();
    // "a" failed to an unknown outcome while online: it waits for the retry timer, and "b" waits
    // behind it.
    expect(fake.sent.map((item) => item.messageId)).toEqual(["a"]);
    expect(entries().map((item) => [item.messageId, item.state])).toEqual([
      ["a", "pending"],
      ["b", "pending"],
    ]);

    timers.shift()!();
    await flush();
    await runner!.idle();
    await flush();
    await runner!.idle();
    expect(fake.sent.map((item) => item.messageId)).toEqual(["a", "a", "b"]);
    expect(entries()).toEqual([]);
  });

  it("fails an entry the host refused and moves on to the next", async () => {
    const fake = fakeHost();
    await recordOutboxEntry(pending("a", 1));
    await recordOutboxEntry(pending("b", 2));
    fake.answers.push(() => Promise.reject(new Error("Unknown agent")));
    start(fake.host);
    await flush();
    await runner!.idle();
    await flush();
    await runner!.idle();

    expect(fake.sent.map((item) => item.messageId)).toEqual(["a", "b"]);
    expect(entries()).toEqual([
      expect.objectContaining({
        messageId: "a",
        state: "failed",
        failure: "rejected",
        error: "Unknown agent",
      }),
    ]);
  });

  it("marks an entry whose earlier attempt the host cannot account for as uncertain", async () => {
    const fake = fakeHost();
    await recordOutboxEntry(pending("a", 1));
    fake.answers.push(() => Promise.reject(new Error("agent_request_outcome_unknown")));
    start(fake.host);
    await flush();
    await runner!.idle();

    expect(entries()).toEqual([
      expect.objectContaining({ messageId: "a", state: "failed", failure: "uncertain" }),
    ]);
  });

  it("removes a waiting entry once its canonical row shows up, without sending it", async () => {
    const fake = fakeHost();
    fake.setOnline(false);
    await recordOutboxEntry(pending("a", 1));
    start(fake.host);
    await flush();
    expect(entries()).toHaveLength(1);

    fake.showInTimeline("a");
    await flush();
    expect(entries()).toEqual([]);
    fake.setOnline(true);
    await flush();
    expect(fake.sent).toEqual([]);
  });
});
