import { describe, expect, it } from "vitest";
import type { PaseoAgentQueueItem } from "@getpaseo/client";
import { newestEditableQueuedMessage } from "./edit-newest-queued";

function item(id: string, overrides: Partial<PaseoAgentQueueItem> = {}): PaseoAgentQueueItem {
  return {
    id,
    seq: 1,
    enqueuedAt: "2026-12-05T10:00:00.000Z",
    text: id,
    sender: { kind: "user" },
    held: false,
    state: "queued",
    ...overrides,
  } as PaseoAgentQueueItem;
}

describe("newestEditableQueuedMessage", () => {
  it("picks the newest message the user queued", () => {
    const queue = { items: [item("a"), item("b")], busy: new Set<string>() };
    expect(newestEditableQueuedMessage(queue)?.id).toBe("b");
  });

  it("skips agent messages, rows being sent and rows with a command in flight", () => {
    const queue = {
      items: [
        item("mine"),
        item("sending", { state: "dispatching" }),
        item("busy"),
        item("from-agent", { sender: { kind: "agent_message", agentId: "agent-1" } }),
      ],
      busy: new Set(["busy"]),
    };
    expect(newestEditableQueuedMessage(queue)?.id).toBe("mine");
  });

  it("returns null when nothing can be edited", () => {
    expect(newestEditableQueuedMessage({ items: [], busy: new Set() })).toBeNull();
  });
});
