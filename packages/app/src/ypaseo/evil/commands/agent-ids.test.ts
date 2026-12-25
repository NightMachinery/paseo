import { describe, expect, it } from "vitest";
import { deskNodeRows, mainAgentRows, spacedId, type DeskNode, type KnownAgent } from "./agent-ids";
import { orderBySource } from "./picker-order";

const NOW = new Date("2026-01-02T12:00:00Z");

function known(id: string, minutesAgo: number, patch: Partial<KnownAgent["agent"]> = {}) {
  return {
    serverId: "srv",
    workspace: "Garden",
    host: null,
    agent: {
      id,
      title: `Title ${id}`,
      provider: "mock",
      model: "fast",
      status: "idle",
      pendingPermissions: [],
      lastActivityAt: new Date(NOW.getTime() - minutesAgo * 60_000),
      archivedAt: null,
      background: false,
      parentAgentId: null,
      ...patch,
    },
  } as KnownAgent;
}

function node(path: string, agentId: string, age: string, state = "active"): DeskNode {
  return { path, agentId, age, state, host: null };
}

describe("agent id rows", () => {
  it("lists main agents by recency, without subagents, archived and background ones", () => {
    const rows = mainAgentRows(
      [
        known("old", 90),
        known("child", 1, { parentAgentId: "old" }),
        known("gone", 2, { archivedAt: NOW }),
        known("hidden", 3, { background: true }),
        known("new", 5, { status: "running" }),
      ],
      null,
      NOW,
    );
    expect(rows.map((row) => row.agentId)).toEqual(["new", "old"]);
    expect(rows[0].detail).toBe("5m · Garden · new");
    expect(rows[0].status?.label).toBe("running");
  });

  it("keeps recency over a better match, and the agent being written to off the first row", () => {
    const rows = mainAgentRows(
      [
        known("me", 0),
        known("b", 5, { title: "Fix the kettle" }),
        known("c", 9, { title: "kettle" }),
      ],
      "me",
      NOW,
    );
    expect(orderBySource(rows, "").map((m) => m.item.agentId)).toEqual(["b", "me", "c"]);
    expect(orderBySource(rows, "kettle").map((m) => m.item.agentId)).toEqual(["b", "c"]);
  });

  it("lists desk nodes by age, dropping quiet ones whose agent is gone or archived", () => {
    const rows = deskNodeRows(
      [
        node("p/old/coord", "a", "2d", "quiet"),
        node("p/lost/coord", "lost", "3d", "quiet"),
        node("p/away/coord", "away", "2h"),
        node("p/archived/coord", "z", "1m"),
        node("p/now/coord", "a", "50s", "waiting on you"),
      ],
      [known("a", 1), known("z", 1, { archivedAt: NOW })],
      null,
    );
    expect(rows.map((row) => row.label)).toEqual(["p/now/coord", "p/away/coord", "p/old/coord"]);
    expect(rows.map((row) => row.status?.label ?? null)).toEqual([
      "waiting on you",
      "active",
      null,
    ]);
  });

  it("puts a space before an id only after a word", () => {
    expect(spacedId("", "x")).toBe("x");
    expect(spacedId("ask ", "x")).toBe("x");
    expect(spacedId("ask", "x")).toBe(" x");
    expect(spacedId("(", "x")).toBe("x");
    expect(spacedId("`", "x")).toBe("x");
  });
});
