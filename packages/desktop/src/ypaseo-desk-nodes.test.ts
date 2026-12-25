import { describe, expect, it } from "vitest";
import { parseDeskNodes, readDeskNodes } from "./ypaseo-desk-nodes";

const LOCAL = "0f8fad5b-d9cb-469f-a165-70867728950e";
const OLDER = "11111111-d9cb-469f-a165-70867728950e";
const REMOTE = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

function written(ts: string, paseo?: string) {
  return { event: { ts, meta: { from: { paseo } } } };
}

const DESK = JSON.stringify({
  runs: [
    {
      path: "demo",
      state: "active",
      age: "1m",
      children: [
        {
          path: "demo/run",
          state: "active",
          age: "1m",
          children: [
            {
              path: "demo/run/coord",
              state: "waiting on you",
              age: "1m",
              paseo: LOCAL.toUpperCase(),
            },
            { path: "demo/run/old", state: "finished", age: "3d", paseo: OLDER },
            { path: "demo/run/nobody", state: "quiet", age: "2d" },
          ],
        },
        {
          path: "demo/remote",
          state: "quiet",
          age: "2h",
          host: "other-mac",
          slots: [
            written("2026-01-02T10:00:00+02:00", OLDER),
            written("2026-01-02T09:00:00Z", REMOTE),
          ],
          tasks: [written("2026-01-03T00:00:00Z")],
        },
      ],
    },
  ],
});

const NODES = [
  { path: "demo/run/coord", state: "waiting on you", age: "1m", host: null, agentId: LOCAL },
  { path: "demo/remote", state: "quiet", age: "2h", host: "other-mac", agentId: REMOTE },
];

function missing(): Error {
  return Object.assign(new Error("spawn agent-desk ENOENT"), { code: "ENOENT" });
}

describe("YPaseo desk nodes", () => {
  it("lists unfinished nodes with their agent, a remote one by its newest writer", () => {
    expect(parseDeskNodes(DESK)).toEqual(NODES);
  });

  it("lists nothing for an empty desk", () => {
    expect(parseDeskNodes(JSON.stringify({ runs: null }))).toEqual([]);
  });

  it("falls back to the go install directory", async () => {
    const tried: string[] = [];
    const nodes = await readDeskNodes(async (command) => {
      tried.push(command);
      if (command === "agent-desk") throw missing();
      return DESK;
    }, "/home/demo");
    expect(tried).toEqual(["agent-desk", "/home/demo/go/bin/agent-desk"]);
    expect(nodes).toEqual(NODES);
  });

  it("says when agent-desk is missing, and passes on any other failure", async () => {
    await expect(readDeskNodes(() => Promise.reject(missing()))).rejects.toThrow("not installed");
    await expect(readDeskNodes(() => Promise.reject(new Error("locked")))).rejects.toThrow(
      "locked",
    );
  });
});
