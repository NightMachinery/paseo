import { afterEach, describe, expect, it } from "vitest";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { clearAsyncStorageStub } from "../../../test-stubs/async-storage";
import type { OutboxEntry } from "./model";
import {
  OUTBOX_KEY_PREFIX,
  OUTBOX_MAX_SAVED_ATTACHMENT_BYTES,
  hydrateMessageOutbox,
  recordOutboxEntry,
  removeOutboxEntry,
  resetMessageOutboxForTests,
  updateOutboxEntry,
  useMessageOutboxStore,
} from "./store";

function entry(overrides: Partial<OutboxEntry> & Pick<OutboxEntry, "messageId">): OutboxEntry {
  return {
    serverId: "server",
    agentId: "agent",
    text: "hello",
    wire: { images: [], attachments: [] },
    mode: { kind: "queue" },
    createdAt: 1,
    state: "sending",
    ...overrides,
  };
}

async function saved(messageId: string): Promise<OutboxEntry | null> {
  const raw = await AsyncStorage.getItem(`${OUTBOX_KEY_PREFIX}${messageId}`);
  return raw ? (JSON.parse(raw) as OutboxEntry) : null;
}

/** Lets queued writes land. */
async function settleWrites(): Promise<void> {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
}

/** A fresh app start: memory gone, device storage kept. */
function restartApp(): void {
  resetMessageOutboxForTests();
}

afterEach(() => {
  resetMessageOutboxForTests();
  clearAsyncStorageStub();
});

describe("message outbox store", () => {
  it("has the message on the device when recording resolves", async () => {
    expect(await recordOutboxEntry(entry({ messageId: "m1" }))).toBe(true);
    expect(await saved("m1")).toMatchObject({ messageId: "m1", text: "hello" });
  });

  it("restores pending entries at start, an interrupted attempt as pending", async () => {
    await recordOutboxEntry(entry({ messageId: "m1", state: "sending" }));
    await recordOutboxEntry(
      entry({ messageId: "m2", state: "failed", failure: "rejected", createdAt: 2 }),
    );
    restartApp();
    await hydrateMessageOutbox();
    const { entries, hydrated } = useMessageOutboxStore.getState();
    expect(hydrated).toBe(true);
    expect(entries.m1).toMatchObject({ state: "pending", text: "hello" });
    expect(entries.m2).toMatchObject({ state: "failed", failure: "rejected" });
    await settleWrites();
    expect((await saved("m1"))?.state).toBe("pending");
  });

  it("keeps an entry added before the saved ones finished loading", async () => {
    await recordOutboxEntry(entry({ messageId: "m1", state: "pending" }));
    restartApp();
    const loading = hydrateMessageOutbox();
    await recordOutboxEntry(entry({ messageId: "m2", createdAt: 2 }));
    await loading;
    expect(Object.keys(useMessageOutboxStore.getState().entries).sort()).toEqual(["m1", "m2"]);
  });

  it("removes a delivered entry from the device", async () => {
    await recordOutboxEntry(entry({ messageId: "m1" }));
    removeOutboxEntry("m1");
    await settleWrites();
    expect(await saved("m1")).toBeNull();
    expect(useMessageOutboxStore.getState().entries.m1).toBeUndefined();
  });

  it("moves an entry to a new id without leaving the old one saved", async () => {
    await recordOutboxEntry(entry({ messageId: "m1", state: "failed", failure: "uncertain" }));
    updateOutboxEntry("m1", (current) => ({ ...current, messageId: "m2", state: "pending" }));
    await settleWrites();
    expect(await saved("m1")).toBeNull();
    expect(await saved("m2")).toMatchObject({ state: "pending" });
  });

  it("saves the text but not attachments too large to save, and fails them after a restart", async () => {
    const big = "x".repeat(OUTBOX_MAX_SAVED_ATTACHMENT_BYTES);
    await recordOutboxEntry(
      entry({
        messageId: "m1",
        wire: { images: [], attachments: [{ type: "text", mimeType: "text/plain", text: big }] },
      }),
    );
    // In memory the attachments are still there for this run's sends.
    expect(useMessageOutboxStore.getState().entries.m1?.wire.attachments).toHaveLength(1);
    expect(await saved("m1")).toMatchObject({
      text: "hello",
      attachmentsNotSaved: true,
      wire: { images: [], attachments: [] },
    });
    restartApp();
    await hydrateMessageOutbox();
    expect(useMessageOutboxStore.getState().entries.m1).toMatchObject({
      text: "hello",
      state: "failed",
      failure: "attachments_not_saved",
    });
  });

  it("ignores a saved value it cannot read", async () => {
    await AsyncStorage.setItem(`${OUTBOX_KEY_PREFIX}broken`, "{not json");
    await hydrateMessageOutbox();
    expect(useMessageOutboxStore.getState().entries).toEqual({});
  });
});
