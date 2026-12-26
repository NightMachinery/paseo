import { describe, expect, it } from "vitest";
import type { AgentRow } from "@/ypaseo/evil/commands/agent-ids";
import { agentIdOptions, findAgentMention, insertAgentId } from "./mention";

const atEnd = (text: string) => findAgentMention(text, text.length);

function row(agentId: string, label: string, order: number, patch: Partial<AgentRow> = {}) {
  return {
    kind: "place",
    place: "agent",
    key: `agent:srv:${agentId}`,
    id: agentId,
    agentId,
    label,
    aliases: ["Garden"],
    order,
    age: order * 60,
    current: false,
    detail: `${order}m · Garden`,
    brief: `${order}m`,
    workspace: "Garden",
    status: null,
    ...patch,
  } as AgentRow;
}

describe("finding an @@ mention", () => {
  it("opens on @@ and takes the words behind it", () => {
    expect(atEnd("@@")).toEqual({ start: 0, end: 2, query: "" });
    expect(atEnd("ask @@kettle copp")).toEqual({ start: 4, end: 17, query: "kettle copp" });
    expect(atEnd("first\n(@@ket")).toEqual({ start: 7, end: 12, query: "ket" });
  });

  it("stops at the caret", () => {
    expect(findAgentMention("ask @@ket please", 9)).toEqual({ start: 4, end: 9, query: "ket" });
    expect(findAgentMention("ask @@ket", 5)).toBeNull();
  });

  it("leaves other text alone", () => {
    for (const text of ["", "@", "@file", "me@@host", "@@@", "@@ -1,3 +1,4", "@@x\ny"]) {
      expect(atEnd(text), text).toBeNull();
    }
  });
});

describe("the agents to pick from", () => {
  const rows = [
    row("me", "Current work", 0, { current: true }),
    row("b", "Fix the kettle", 1, { status: { bucket: "running", label: "running" } }),
    row("c", "Kettle", 2),
  ];

  it("keeps the most recent first and the agent written to off the first place", () => {
    expect(agentIdOptions(rows, "").map((option) => option.agentId)).toEqual(["b", "me", "c"]);
  });

  it("narrows by title, other names and id", () => {
    expect(agentIdOptions(rows, "kettle fix").map((option) => option.agentId)).toEqual(["b"]);
    expect(agentIdOptions(rows, "garden")).toHaveLength(3);
    expect(agentIdOptions(rows, "nothing")).toEqual([]);
    expect(agentIdOptions(rows, "kettle")[0]).toMatchObject({ tag: "running", description: "1m" });
  });

  it("says the workspace and the desk nodes on lines of their own, a typed node first", () => {
    const desk = ["p/new/coord", "p/old/coord"];
    const held = [
      row("d", "Stew", 1, { desk, aliases: desk }),
      row("e", "p/x/lead", 2, { desk: ["p/x/lead"], workspace: null }),
    ];
    const notes = (query: string) => agentIdOptions(held, query).map((option) => option.notes);
    const workspace = { kind: "workspace", text: "Garden" };
    expect(notes("")).toEqual([
      [workspace, { kind: "desk", text: "p/new/coord, p/old/coord" }],
      [],
    ]);
    expect(notes("old")).toEqual([[workspace, { kind: "desk", text: "p/old/coord, p/new/coord" }]]);
  });
});

describe("inserting the id", () => {
  const insert = (text: string, caret: number) =>
    insertAgentId(text, findAgentMention(text, caret)!, "1234-abcd");

  it("replaces what was typed and leaves the caret behind a space", () => {
    expect(insert("ask @@ket", 9)).toEqual({ text: "ask 1234-abcd ", caret: 14 });
    expect(insert("ask @@ketplease", 9)).toEqual({ text: "ask 1234-abcd please", caret: 14 });
  });

  it("adds no second space, and none before punctuation", () => {
    expect(insert("ask @@ket please", 9)).toEqual({ text: "ask 1234-abcd please", caret: 13 });
    expect(insert("ask @@ket, please", 9)).toEqual({ text: "ask 1234-abcd, please", caret: 13 });
  });
});
