// YPaseo fork: see YPASEO.md (queue-batch-ui).
import type { PaseoAgentQueueItem } from "@getpaseo/client";
import { describe, expect, it } from "vitest";
import { applyQueueEdit } from "./edit";
import { groupQueueRows } from "./plan-view";

const agent = { kind: "agent_message", agentId: "worker" } as const;

function item(id: string, seq: number, patch: Partial<PaseoAgentQueueItem> = {}) {
  const base: PaseoAgentQueueItem = {
    id,
    seq,
    enqueuedAt: "2026-12-19T00:00:00.000Z",
    text: id,
    sender: agent,
    held: false,
    state: "queued",
    batchable: true,
  };
  return Object.assign(base, patch);
}

/** a (batchable), own (a person's, not batchable), c (batchable). */
function queue(): PaseoAgentQueueItem[] {
  return [
    item("a", 1),
    item("own", 2, { sender: { kind: "user" }, batchable: false }),
    item("c", 3),
  ];
}

function view(items: readonly PaseoAgentQueueItem[], editable = true) {
  const rows = items.map((entry) => ({ id: entry.id, disabled: entry.state === "dispatching" }));
  return groupQueueRows({ items, rows, editable });
}

type Groups = ReturnType<typeof view>;
const rowIdsOf = (group: Groups[number]) => group.rows.map(({ row }) => row.id);
const rowIds = (groups: Groups) => groups.map(rowIdsOf);

function state(items: PaseoAgentQueueItem[]) {
  return { items, byId: new Map(items.map((entry) => [entry.id, entry])), meta: { held: false } };
}

describe("groupQueueRows", () => {
  it("groups the batch first and keeps the message that is not batchable on its own", () => {
    const groups = view(queue());
    expect(rowIds(groups)).toEqual([["a", "c"], ["own"]]);
    expect(groups.map((group) => group.together)).toEqual([true, false]);
    expect(groups[0]).toMatchObject({ canMoveUp: false, canMoveDown: true, leadId: "a" });
    expect(groups[0]!.rows.map(({ controls }) => controls)).toEqual([
      { messageId: "a", batchable: true, canMoveUp: false, canMoveDown: true },
      { messageId: "c", batchable: true, canMoveUp: true, canMoveDown: false },
    ]);
    expect(groups[1]!.rows[0]!.controls).toEqual({
      messageId: "own",
      batchable: false,
      canMoveUp: true,
      canMoveDown: false,
    });
  });

  it("shows the queue as it was, without controls, for a host that cannot edit it", () => {
    const groups = view(queue(), false);
    expect(rowIds(groups)).toEqual([["a"], ["own"], ["c"]]);
    expect(groups.every((group) => !group.together && group.rows[0]!.controls === null)).toBe(true);
  });

  it("gives a dispatching message no controls and lets nothing move above it", () => {
    const items = [item("sending", 1, { state: "dispatching", batchable: false }), ...queue()];
    const groups = view(items);
    expect(groups[0]!.rows[0]!.controls).toBeNull();
    expect(groups[1]).toMatchObject({ together: true, canMoveUp: false });
  });
});

describe("applyQueueEdit", () => {
  const ids = (next: ReturnType<typeof applyQueueEdit>) => next?.items.map((entry) => entry.id);

  it("re-plans at once when a row is toggled", () => {
    const next = applyQueueEdit(state(queue()), "own", { kind: "batchable", batchable: true });
    expect(view(next!.items).map((group) => group.rows.length)).toEqual([3]);
  });

  it("moves the message that is not batchable above the batch", () => {
    const next = applyQueueEdit(state(queue()), "own", {
      kind: "move",
      direction: "up",
      scope: "message",
    });
    expect(ids(next)).toEqual(["own", "a", "c"]);
    expect(next!.items.map((entry) => entry.seq)).toEqual([1, 2, 3]);
    expect(rowIds(view(next!.items))).toEqual([["own"], ["a", "c"]]);
  });

  it("moves a whole batch, and leaves dispatching or unchanged rows alone", () => {
    const moved = applyQueueEdit(state(queue()), "c", {
      kind: "move",
      direction: "down",
      scope: "turn",
    });
    expect(ids(moved)).toEqual(["own", "a", "c"]);
    const sending = queue();
    sending[0]!.state = "dispatching";
    expect(applyQueueEdit(state(sending), "a", { kind: "batchable", batchable: false })).toBeNull();
    expect(applyQueueEdit(state(queue()), "a", { kind: "batchable", batchable: true })).toBeNull();
  });
});
