// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  captureStagedProviderSwitch,
  useStagedProviderSwitchStore,
} from "@/composer/provider-switch";
import { i18n } from "@/i18n/i18next";
import { buildDraftStoreKey } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import { clearAsyncStorageStub } from "../../../test-stubs/async-storage";
import {
  canRetryOutboxEntry,
  discardOutboxEntry,
  editOutboxEntry,
  retryOutboxEntry,
} from "./actions";
import { outboxStatusText, useVisibleOutboxEntries } from "./chat-rows";
import type { OutboxEntry } from "./model";
import { recordOutboxEntry, resetMessageOutboxForTests, useMessageOutboxStore } from "./store";

const draftKey = buildDraftStoreKey({ serverId: "server", agentId: "agent" });

function failed(overrides: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    serverId: "server",
    agentId: "agent",
    messageId: "m1",
    text: "lost message",
    wire: {
      images: [
        {
          id: "img-1",
          mimeType: "image/png",
          storageType: "web-indexeddb",
          storageKey: "img-1",
          createdAt: 1,
        },
      ],
      attachments: [{ type: "text", mimeType: "text/plain", text: "context" }],
    },
    mode: { kind: "send", activeTurnBehavior: "interrupt" },
    createdAt: 1,
    state: "failed",
    failure: "rejected",
    error: "Unknown agent",
    ...overrides,
  };
}

afterEach(() => {
  resetMessageOutboxForTests();
  clearAsyncStorageStub();
  useDraftStore.getState().clearDraftInput({ draftKey, lifecycle: "abandoned" });
  useStagedProviderSwitchStore.getState().clear("server", "agent");
});

describe("outbox actions", () => {
  it("puts a message back after what the composer holds, with its attachments", async () => {
    await recordOutboxEntry(failed());
    useDraftStore.getState().saveDraftInput({
      draftKey,
      draft: { text: "typed since", attachments: [] },
    });

    expect(editOutboxEntry("m1")).toBe(true);

    expect(useDraftStore.getState().getDraftInput(draftKey)).toEqual({
      text: "typed since\n\nlost message",
      attachments: [
        { kind: "image", metadata: expect.objectContaining({ id: "img-1" }) },
        {
          kind: "agent_attachment",
          attachment: { type: "text", mimeType: "text/plain", text: "context" },
        },
      ],
    });
    expect(useMessageOutboxStore.getState().entries).toEqual({});
  });

  it("stages the provider switch the message carried again", async () => {
    const providerSwitch = {
      provider: "codex",
      model: null,
      thinkingOptionId: null,
      modeId: null,
      providerOptions: {},
    };
    await recordOutboxEntry(failed({ providerSwitch }));
    editOutboxEntry("m1");
    expect(captureStagedProviderSwitch("server", "agent")?.snapshot).toEqual(providerSwitch);
  });

  it("retries a refused message as pending and discards on request", async () => {
    await recordOutboxEntry(failed());
    retryOutboxEntry("m1");
    expect(useMessageOutboxStore.getState().entries.m1).toMatchObject({ state: "pending" });
    discardOutboxEntry("m1");
    expect(useMessageOutboxStore.getState().entries).toEqual({});
  });

  it("does not act on a message while it is being sent", async () => {
    await recordOutboxEntry(failed({ state: "sending" }));
    expect(editOutboxEntry("m1")).toBe(false);
    discardOutboxEntry("m1");
    expect(useMessageOutboxStore.getState().entries.m1).toBeDefined();
  });

  it("offers no retry for a message that lost its attachments", () => {
    expect(canRetryOutboxEntry(failed({ failure: "attachments_not_saved" }))).toBe(false);
    expect(canRetryOutboxEntry(failed())).toBe(true);
  });
});

describe("outbox rows", () => {
  it("lists the chat's waiting and failed messages, not one being sent", async () => {
    const { result } = renderHook(() => useVisibleOutboxEntries("server", "agent"));
    await act(async () => {
      await recordOutboxEntry(failed({ messageId: "sending", state: "sending", createdAt: 3 }));
      await recordOutboxEntry(failed({ messageId: "waiting", state: "pending", createdAt: 2 }));
      await recordOutboxEntry(failed({ messageId: "refused", createdAt: 1 }));
      await recordOutboxEntry(failed({ messageId: "elsewhere", agentId: "other" }));
    });
    expect(result.current.map((entry) => entry.messageId)).toEqual(["refused", "waiting"]);
  });

  it("says why a message waits or failed", () => {
    const t = i18n.t.bind(i18n);
    const pending = failed({ state: "pending", failure: undefined, error: undefined });
    expect(outboxStatusText(t, pending, false)).toBe("Waiting for connection");
    expect(outboxStatusText(t, pending, true)).toBe("Not confirmed by the host yet; sending again");
    expect(outboxStatusText(t, failed(), true)).toBe("Not sent: Unknown agent");
    expect(outboxStatusText(t, failed({ failure: "attachments_not_saved" }), true)).toContain(
      "add them again",
    );
  });
});
