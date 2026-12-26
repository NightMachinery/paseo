import { describe, expect, it } from "vitest";
import type { DeskNode } from "@getpaseo/protocol/ypaseo/desk-nodes";
import {
  deskNodeRows,
  mainAgentRows,
  mentionRows,
  mergeDeskNodes,
  spacedId,
  type KnownAgent,
} from "./agent-ids";
import { orderBySource } from "./picker-order";

const NOW = new Date("2026-01-02T12:00:00Z");

function known(id: string, minutesAgo: number, patch: Partial<KnownAgent["agent"]> = {}) {
  return {
    serverId: "srv",
    workspace: "Garden",
    project: null,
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
      cwd: "/Users/someone/code/garden",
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

  it("finds an agent by its project and folder, below what matches by name", () => {
    const kitchen = known("k", 1, { title: "Boil water", cwd: "/home/someone/code/kitchen/stove" });
    const rows = mainAgentRows(
      [
        { ...kitchen, workspace: "Tea", project: { name: "Kitchen", path: "/home/someone/code" } },
        known("b", 5, { title: "Kitchen plan" }),
        known("c", 9),
      ],
      null,
      NOW,
    );
    const ids = (query: string) => orderBySource(rows, query).map((match) => match.item.agentId);
    expect(rows[0]).toMatchObject({
      detail: "1m · Kitchen · Tea · k",
      workspace: "Tea",
      brief: "1m · Kitchen · k",
    });
    expect(ids("kitchen")).toEqual(["b", "k"]);
    expect(ids("stove boil")).toEqual(["k"]);
    expect(ids("code/garden")).toEqual(["b", "c"]);
    // The home directory would match every agent.
    expect(ids("someone")).toEqual([]);
  });

  it("puts agents and desk nodes in one list, one row for each agent", () => {
    const rows = mentionRows(
      [known("a", 60), known("b", 5), known("child", 1, { parentAgentId: "a" })],
      [
        node("p/old/coord", "a", "3h", "quiet"),
        node("p/new/coord", "a", "2m", "waiting on you"),
        node("p/work/coord", "b", "1m"),
        node("p/child/lead", "child", "30m"),
        node("p/away/coord", "away", "2d"),
      ],
      null,
      NOW,
    );
    expect(rows.map((row) => row.agentId)).toEqual(["b", "child", "a", "away"]);
    expect(rows.map((row) => row.order)).toEqual([0, 1, 2, 3]);
    expect(rows[2]).toMatchObject({
      label: "Title a",
      desk: ["p/new/coord", "p/old/coord"],
      status: { label: "waiting on you" },
    });
    expect(rows[0].status).toBeNull();
    expect(rows[3].label).toBe("p/away/coord");
    expect(orderBySource(rows, "old coord").map((match) => match.item.agentId)).toEqual(["a"]);
  });

  it("takes a node from the desk of its own machine, and each node once", () => {
    const own = node("p/x/coord", "right", "1m");
    const copy = { ...node("p/x/coord", "guess", "1m"), host: "mac-a" };
    const far = { ...node("p/y/coord", "far", "1h"), host: "mac-c" };
    const nodes = mergeDeskNodes([
      { host: "Mac B", nodes: [copy, far] },
      { host: "Mac A", nodes: [own, far] },
    ]);
    expect(nodes).toEqual([{ ...own, host: "Mac A" }, far]);
  });

  it("puts a space before an id only after a word", () => {
    expect(spacedId("", "x")).toBe("x");
    expect(spacedId("ask ", "x")).toBe("x");
    expect(spacedId("ask", "x")).toBe(" x");
    expect(spacedId("(", "x")).toBe("x");
    expect(spacedId("`", "x")).toBe("x");
  });
});
