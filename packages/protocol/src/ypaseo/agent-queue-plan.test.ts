import { describe, expect, it } from "vitest";
import {
  isQueuedCommand,
  moveInQueue,
  planQueueDelivery,
  type QueuePlanEntry,
} from "./agent-queue-plan.js";

/** `a` batchable, `B` not; `@mode` sets a session mode, `>` a provider switch, `!` dispatching. */
function queue(spec: string): QueuePlanEntry[] {
  return spec.split(" ").map((token) => {
    const [name = "", mode] = token.replace(/[>!]/g, "").split("@");
    const entry: QueuePlanEntry = { id: name, batchable: name === name.toLowerCase() };
    if (mode) entry.sessionMode = mode;
    if (token.includes(">")) entry.providerSwitch = true;
    if (token.includes("!")) entry.dispatching = true;
    return entry;
  });
}

function plan(entries: QueuePlanEntry[]): string[][] {
  return planQueueDelivery(entries, (entry) => entry).map((turn) => turn.map(({ id }) => id));
}

function move(
  spec: string,
  id: string,
  direction: "up" | "down",
  scope: "message" | "turn" = "message",
) {
  const result = moveInQueue(queue(spec), id, direction, scope);
  return "order" in result ? result.order.join(" ") : result.refused;
}

describe("planQueueDelivery (Gather)", () => {
  it("gathers every batchable message at the first one's position", () => {
    expect(plan(queue("a B c"))).toEqual([["a", "c"], ["B"]]);
    expect(plan(queue("B a c"))).toEqual([["B"], ["a", "c"]]);
    expect(plan(queue("a B c D e"))).toEqual([["a", "c", "e"], ["B"], ["D"]]);
  });

  it("gives every message that is not batchable a turn of its own", () => {
    expect(plan(queue("A B"))).toEqual([["A"], ["B"]]);
  });

  it("leaves a message whose mode conflicts with the first for a later batch", () => {
    expect(plan(queue("a b@plan c d@plan"))).toEqual([
      ["a", "c"],
      ["b", "d"],
    ]);
    expect(plan(queue("a@plan b c@build d@plan"))).toEqual([["a", "b", "d"], ["c"]]);
  });

  it("does not gather across a provider switch, which runs alone", () => {
    expect(plan(queue("a B c> d e"))).toEqual([["a"], ["B"], ["c"], ["d", "e"]]);
  });

  it("keeps a person's slash command in a turn of its own", () => {
    const entries = queue("a b c");
    entries[1]!.command = true;
    expect(plan(entries)).toEqual([["a", "c"], ["b"]]);
    expect(isQueuedCommand("/compact now")).toBe(true);
    expect(isQueuedCommand("/tmp/build.log failed")).toBe(false);
  });

  it("puts what is already dispatching first", () => {
    expect(plan(queue("a B! c d!"))).toEqual([
      ["B", "d"],
      ["a", "c"],
    ]);
  });

  it("ignores holds: a held queue keeps its plan", () => {
    const entries = queue("a B c");
    for (const entry of entries) Object.assign(entry, { held: true });
    expect(plan(entries)).toEqual([["a", "c"], ["B"]]);
  });
});

describe("moveInQueue", () => {
  it("moves a single message up past a batch to just before its earliest member", () => {
    expect(move("a B c", "B", "up")).toBe("B a c");
    expect(plan(queue("B a c"))).toEqual([["B"], ["a", "c"]]);
  });

  it("moves a single message down past a batch to just after its last member", () => {
    expect(move("B a c", "B", "down")).toBe("a c B");
  });

  it("moves a single message past a single message", () => {
    expect(move("a B c D", "D", "up")).toBe("a D B c");
    expect(plan(queue("a D B c"))).toEqual([["a", "c"], ["D"], ["B"]]);
  });

  it("moves a batch as a whole, its members together and in order", () => {
    expect(move("a B c D", "c", "down", "turn")).toBe("B a c D");
    expect(move("B a c D", "a", "down", "turn")).toBe("B D a c");
    expect(move("B D a c", "c", "up", "turn")).toBe("B a c D");
  });

  it("reorders a member inside its batch without moving the batch", () => {
    expect(move("a B c", "a", "down")).toBe("c B a");
    expect(plan(queue("c B a"))).toEqual([["c", "a"], ["B"]]);
    expect(move("a B c", "c", "up")).toBe("c B a");
  });

  it("refuses moves off either end, of unknown and of dispatching messages", () => {
    expect(move("a B c", "a", "up")).toBe("at_edge");
    expect(move("a B c", "c", "down")).toBe("at_edge");
    expect(move("a B c", "a", "up", "turn")).toBe("at_edge");
    expect(move("a B c", "B", "down")).toBe("at_edge");
    expect(move("a B c", "x", "up")).toBe("not_found");
    expect(move("A! B", "A", "down")).toBe("already_dispatching");
  });

  it("never moves anything above what is dispatching", () => {
    expect(move("A! B c", "B", "up")).toBe("at_edge");
    expect(move("A! B c", "c", "up")).toBe("c B");
  });
});
