import { describe, expect, it } from "vitest";
import {
  chatsWithDueEntries,
  deliveredIdsInTimeline,
  hasEarlierWaitingEntry,
  nextDueEntry,
  restoreEntry,
  retryEntry,
  settleAttempt,
  type OutboxEntry,
} from "./model";

function entry(overrides: Partial<OutboxEntry> & Pick<OutboxEntry, "messageId">): OutboxEntry {
  return {
    serverId: "server",
    agentId: "agent",
    text: `text of ${overrides.messageId}`,
    wire: { images: [], attachments: [] },
    mode: { kind: "send", activeTurnBehavior: "interrupt" },
    createdAt: 1,
    state: "pending",
    ...overrides,
  };
}

function byId(...entries: OutboxEntry[]): Record<string, OutboxEntry> {
  return Object.fromEntries(entries.map((item) => [item.messageId, item]));
}

describe("outbox entry state machine", () => {
  it("leaves the outbox once delivered, from any state", () => {
    for (const state of ["sending", "pending", "failed"] as const) {
      expect(settleAttempt(entry({ messageId: "m", state }), { kind: "delivered" })).toBeNull();
    }
  });

  it("keeps an attempt of unknown outcome pending", () => {
    expect(
      settleAttempt(entry({ messageId: "m", state: "sending" }), {
        kind: "unknown",
        error: "connection lost",
      }),
    ).toMatchObject({ state: "pending", error: "connection lost" });
  });

  it("fails an entry the host refused", () => {
    expect(
      settleAttempt(entry({ messageId: "m", state: "sending" }), {
        kind: "failed",
        failure: "rejected",
        error: "Unknown agent",
      }),
    ).toMatchObject({ state: "failed", failure: "rejected", error: "Unknown agent" });
  });

  it("ignores the end of an attempt for an entry no longer sending", () => {
    const failed = entry({ messageId: "m", state: "failed", failure: "rejected" });
    expect(settleAttempt(failed, { kind: "unknown" })).toBe(failed);
  });

  it("restores an attempt that died with the app as pending", () => {
    expect(restoreEntry(entry({ messageId: "m", state: "sending" })).state).toBe("pending");
    const pending = entry({ messageId: "p" });
    expect(restoreEntry(pending)).toBe(pending);
  });

  it("fails a restored entry whose attachments were only in memory", () => {
    expect(restoreEntry(entry({ messageId: "m", attachmentsNotSaved: true }))).toMatchObject({
      state: "failed",
      failure: "attachments_not_saved",
    });
  });

  it("retries with the same message id, unless the host cannot tell what became of it", () => {
    const rejected = entry({ messageId: "m", state: "failed", failure: "rejected", error: "x" });
    const retried = retryEntry(rejected, () => "fresh");
    expect(retried).toMatchObject({ messageId: "m", state: "pending" });
    expect(retried.failure).toBeUndefined();
    expect(retried.error).toBeUndefined();

    const uncertain = entry({ messageId: "m", state: "failed", failure: "uncertain" });
    expect(retryEntry(uncertain, () => "fresh")).toMatchObject({
      messageId: "fresh",
      state: "pending",
    });
  });

  it("does not retry an entry that lost its attachments", () => {
    const lost = entry({ messageId: "m", state: "failed", failure: "attachments_not_saved" });
    expect(retryEntry(lost, () => "fresh")).toBe(lost);
  });
});

describe("outbox ordering", () => {
  it("sends a chat's entries one at a time, oldest first", () => {
    const first = entry({ messageId: "a", createdAt: 1 });
    const second = entry({ messageId: "b", createdAt: 2 });
    expect(nextDueEntry(byId(second, first), "server", "agent")?.messageId).toBe("a");
    expect(
      nextDueEntry(byId({ ...first, state: "sending" }, second), "server", "agent"),
    ).toBeNull();
  });

  it("does not hold a chat back behind a failed entry", () => {
    const failed = entry({ messageId: "a", createdAt: 1, state: "failed", failure: "rejected" });
    const later = entry({ messageId: "b", createdAt: 2 });
    expect(nextDueEntry(byId(failed, later), "server", "agent")?.messageId).toBe("b");
    expect(hasEarlierWaitingEntry(byId(failed), later)).toBe(false);
  });

  it("makes a new message wait behind one still in flight or pending", () => {
    const sending = entry({ messageId: "a", state: "sending" });
    const fresh = entry({ messageId: "b", createdAt: 2 });
    expect(hasEarlierWaitingEntry(byId(sending), fresh)).toBe(true);
    expect(hasEarlierWaitingEntry(byId(entry({ messageId: "a" })), fresh)).toBe(true);
    expect(hasEarlierWaitingEntry(byId(entry({ messageId: "a", agentId: "other" })), fresh)).toBe(
      false,
    );
  });

  it("lists each chat with an entry due", () => {
    const entries = byId(
      entry({ messageId: "a" }),
      entry({ messageId: "b", createdAt: 2 }),
      entry({ messageId: "c", agentId: "other", state: "sending" }),
      entry({ messageId: "d", agentId: "other", createdAt: 2 }),
      entry({ messageId: "e", serverId: "server-2" }),
    );
    expect(chatsWithDueEntries(entries)).toEqual([
      { serverId: "server", agentId: "agent" },
      { serverId: "server-2", agentId: "agent" },
    ]);
  });
});

describe("delivery evidence in the timeline", () => {
  it("counts only canonical user rows", () => {
    const ids = new Set(["m1", "m2", "m3"]);
    expect(
      deliveredIdsInTimeline(
        [
          // The app's own optimistic row: no evidence.
          { kind: "user_message", clientMessageId: "m1" },
          { kind: "user_message", clientMessageId: "m2", messageId: "m2" },
          { kind: "user_message", clientMessageId: "m3", timelineCursor: { epoch: "e", seq: 1 } },
          { kind: "assistant_message", clientMessageId: "m1", messageId: "m1" },
        ],
        ids,
      ),
    ).toEqual(["m2", "m2", "m3"]);
  });
});
