import { describe, expect, it } from "vitest";
import type { RecentPlace } from "../evil/commands/recent";
import {
  closeLadder,
  EMPTY_SWITCHER,
  LADDER_ROWS,
  ladderRows,
  lastWorkspace,
  openLadder,
  parseSwitcher,
  placeKey,
  pruneSwitcher,
  recordArrival,
  serializeSwitcher,
  tapSwitch,
  workspacePlace,
  type SwitcherState,
} from "./model";

function ws(id: string, serverId = "s1"): RecentPlace {
  return workspacePlace({ serverId, workspaceId: id });
}

const alive = () => true;

/** Visits the workspaces in order, one minute apart; the last one is where you are. */
function visited(...workspaceIds: string[]): SwitcherState {
  let state = EMPTY_SWITCHER;
  workspaceIds.forEach((id, index) => {
    state = recordArrival(state, ws(id), index * 60_000);
  });
  return state;
}

function ids(places: readonly RecentPlace[]): string[] {
  return places.map((place) => place.workspaceId);
}

describe("recordArrival", () => {
  it("moves the arrival to the front and stamps the workspace you left", () => {
    const state = recordArrival(visited("a", "b"), ws("c"), 500_000, "Cee");
    expect(ids(state.recent.places)).toEqual(["c", "b", "a"]);
    expect(state.seenAt[placeKey(ws("b"))]).toBe(500_000);
    expect(state.seenAt[placeKey(ws("c"))]).toBe(500_000);
    expect(state.seenAt[placeKey(ws("a"))]).toBe(60_000);
    expect(state.names[placeKey(ws("c"))]).toBe("Cee");
  });

  it("keeps the same object when you stay in the same workspace", () => {
    const state = visited("a", "b");
    expect(recordArrival(state, ws("b"), 999_999)).toBe(state);
  });

  it("tells workspaces on different hosts apart", () => {
    let state = recordArrival(EMPTY_SWITCHER, ws("a", "s1"), 0);
    state = recordArrival(state, ws("a", "s2"), 1);
    expect(state.recent.places).toHaveLength(2);
  });
});

describe("tap", () => {
  it("goes to the last workspace", () => {
    const state = visited("a", "b", "c");
    expect(lastWorkspace(state, ws("c"), alive)?.workspaceId).toBe("b");
    const tap = tapSwitch(state, ws("c"), alive, 1_000_000);
    expect(tap.target?.workspaceId).toBe("b");
    expect(ids(tap.state.recent.places)).toEqual(["b", "c", "a"]);
    expect(tap.state.recent.cycle).toBeNull();
  });

  it("toggles between the last two on separate taps (Alt-Tab)", () => {
    let state = visited("a", "b", "c");
    let current = ws("c");
    const targets: string[] = [];
    for (let i = 0; i < 4; i++) {
      const tap = tapSwitch(state, current, alive, i);
      state = tap.state;
      if (!tap.target) throw new Error("no target");
      current = tap.target;
      // The arrival the app reports afterwards changes nothing.
      expect(recordArrival(state, current, i)).toBe(state);
      targets.push(current.workspaceId);
    }
    expect(targets).toEqual(["b", "c", "b", "c"]);
  });

  it("skips workspaces that are gone and goes nowhere when none is left", () => {
    const state = visited("a", "b", "c");
    const noB = (place: RecentPlace) => place.workspaceId !== "b";
    expect(tapSwitch(state, ws("c"), noB, 0).target?.workspaceId).toBe("a");
    const alone = visited("a");
    const tap = tapSwitch(alone, ws("a"), alive, 0);
    expect(tap.target).toBeNull();
    expect(tap.state.recent.cycle).toBeNull();
    expect(lastWorkspace(alone, ws("a"), alive)).toBeNull();
  });
});

describe("ladder", () => {
  it("freezes the order with where you are as row 0, capped at LADDER_ROWS", () => {
    const many = Array.from({ length: LADDER_ROWS + 3 }, (_, i) => `w${i}`);
    const state = openLadder(visited(...many), ws(many.at(-1) ?? ""), alive);
    const rows = ladderRows(state);
    expect(rows).toHaveLength(LADDER_ROWS);
    expect(rows[0]?.workspaceId).toBe(many.at(-1));
    expect(rows[1]?.workspaceId).toBe(many.at(-2));
  });

  it("ignores arrivals while open", () => {
    const state = openLadder(visited("a", "b", "c"), ws("c"), alive);
    expect(recordArrival(state, ws("a"), 5)).toBe(state);
  });

  it("releasing on a row goes there and puts it in front", () => {
    const state = openLadder(visited("a", "b", "c", "d"), ws("d"), alive);
    const closed = closeLadder(state, 2, 7);
    expect(closed.target?.workspaceId).toBe("b");
    expect(ids(closed.state.recent.places)).toEqual(["b", "d", "c", "a"]);
    expect(closed.state.recent.cycle).toBeNull();
    expect(closed.state.seenAt[placeKey(ws("d"))]).toBe(7);
  });

  it("cancelling (row null or 0) goes nowhere and keeps the order", () => {
    const state = openLadder(visited("a", "b", "c"), ws("c"), alive);
    for (const row of [null, 0]) {
      const closed = closeLadder(state, row, 1);
      expect(closed.target).toBeNull();
      expect(ids(closed.state.recent.places)).toEqual(["c", "b", "a"]);
      expect(ladderRows(closed.state)).toEqual([]);
    }
  });

  it("a row past the end clamps to the oldest", () => {
    const state = openLadder(visited("a", "b", "c"), ws("c"), alive);
    expect(closeLadder(state, 9, 0).target?.workspaceId).toBe("a");
  });

  it("drops gone workspaces from the frozen order", () => {
    const state = openLadder(visited("a", "b", "c"), ws("c"), (place) => place.workspaceId !== "b");
    expect(ids(ladderRows(state))).toEqual(["c", "a"]);
  });
});

describe("prune and storage", () => {
  it("prunes gone workspaces with their stamps and names", () => {
    const state = recordArrival(visited("a", "b"), ws("c"), 9, "Cee");
    const pruned = pruneSwitcher(state, (place) => place.workspaceId !== "c");
    expect(ids(pruned.recent.places)).toEqual(["b", "a"]);
    expect(pruned.names).toEqual({});
    expect(Object.keys(pruned.seenAt).sort()).toEqual([placeKey(ws("a")), placeKey(ws("b"))]);
    expect(pruneSwitcher(pruned, alive)).toBe(pruned);
  });

  it("round-trips and survives bad input", () => {
    const state = recordArrival(visited("a", "b"), ws("c"), 9, "Cee");
    expect(parseSwitcher(serializeSwitcher(state))).toEqual(state);
    expect(parseSwitcher(null)).toBe(EMPTY_SWITCHER);
    expect(parseSwitcher("{")).toBe(EMPTY_SWITCHER);
    expect(parseSwitcher('{"places":3}')).toBe(EMPTY_SWITCHER);
    const partial = parseSwitcher(
      '{"places":[{"serverId":"s","workspaceId":"w"},{"serverId":1}],"seenAt":{"s:w":"x"}}',
    );
    expect(partial.recent.places).toEqual([ws("w", "s")]);
    expect(partial.seenAt).toEqual({});
  });
});
