import { describe, expect, it } from "vitest";
import {
  EMPTY_RECENT,
  endRecentCycle,
  parseRecent,
  pointAt,
  prunePlaces,
  RECENT_CAP,
  serializeRecent,
  stepRecent,
  visitPlace,
  type RecentPlace,
  type RecentState,
} from "./recent";

function place(workspace: string, tab: string | null = `${workspace}-tab`): RecentPlace {
  return { serverId: "srv", workspaceId: workspace, tabId: tab };
}

const A = place("a");
const B = place("b");
const C = place("c");
const D = place("d");
const always = () => true;

function visits(...places: RecentPlace[]): RecentState {
  return places.reduce(visitPlace, EMPTY_RECENT);
}

function names(state: RecentState): string[] {
  return state.places.map((p) => `${p.workspaceId}${p.tabId === null ? "" : `:${p.tabId}`}`);
}

/** One press of older (or newer), from current, then the end of the cycle. */
function press(state: RecentState, current: RecentPlace, delta: number) {
  const step = stepRecent({ state, current, delta, isAlive: always });
  return { step, ended: endRecentCycle(step.state) };
}

describe("visitPlace", () => {
  it("keeps the most recent place first and drops duplicates", () => {
    expect(names(visits(A, B, C, A))).toEqual(["a:a-tab", "c:c-tab", "b:b-tab"]);
  });

  it("counts a tab in the same workspace as its own place", () => {
    const a2 = place("a", "a-other");
    expect(names(visits(A, a2))).toEqual(["a:a-other", "a:a-tab"]);
  });

  it("merges an arrival without a tab with the tab that shows a moment later", () => {
    expect(names(visits(B, place("a", null), A))).toEqual(["a:a-tab", "b:b-tab"]);
    expect(names(visits(B, A, place("a", null)))).toEqual(["a:a-tab", "b:b-tab"]);
  });

  it("is ignored during a cycle (the order is frozen)", () => {
    const { step } = press(visits(C, B, A), A, 1);
    expect(visitPlace(step.state, D)).toBe(step.state);
  });

  it("keeps at most RECENT_CAP places", () => {
    const many = Array.from({ length: RECENT_CAP + 5 }, (_, i) => place(`w${i}`));
    expect(visits(...many).places).toHaveLength(RECENT_CAP);
    expect(visits(...many).places[0].workspaceId).toBe(`w${RECENT_CAP + 4}`);
  });
});

describe("stepRecent and endRecentCycle", () => {
  it("goes older one place per step through a frozen order, and commits on end", () => {
    const state = visits(D, C, B, A);
    let step = stepRecent({ state, current: A, delta: 1, isAlive: always });
    expect(step.target).toEqual(B);
    expect(step.position).toEqual({ index: 2, total: 4 });
    step = stepRecent({ state: step.state, current: B, delta: 1, isAlive: always });
    expect(step.target).toEqual(C);
    expect(names(step.state)).toEqual(["a:a-tab", "b:b-tab", "c:c-tab", "d:d-tab"]);
    expect(names(endRecentCycle(step.state))).toEqual(["c:c-tab", "a:a-tab", "b:b-tab", "d:d-tab"]);
  });

  it("toggles between the last two places on separate presses", () => {
    const first = press(visits(C, B, A), A, 1);
    expect(first.step.target).toEqual(B);
    const second = press(first.ended, B, 1);
    expect(second.step.target).toEqual(A);
    expect(names(second.ended)).toEqual(["a:a-tab", "b:b-tab", "c:c-tab"]);
  });

  it("goes newer again inside a cycle", () => {
    const older = stepRecent({ state: visits(C, B, A), current: A, delta: 2, isAlive: always });
    expect(older.target).toEqual(C);
    const newer = stepRecent({ state: older.state, current: C, delta: -1, isAlive: always });
    expect(newer.target).toEqual(B);
    expect(newer.position).toEqual({ index: 2, total: 3 });
  });

  it("takes a count", () => {
    const step = stepRecent({ state: visits(D, C, B, A), current: A, delta: 3, isAlive: always });
    expect(step.target).toEqual(D);
  });

  it("clamps at the ends and says which, without wrapping", () => {
    const old = stepRecent({ state: visits(C, B, A), current: A, delta: 5, isAlive: always });
    expect(old.target).toEqual(C);
    expect(old.edge).toBe("oldest");
    const again = stepRecent({ state: old.state, current: C, delta: 1, isAlive: always });
    expect(again.target).toBeNull();
    expect(again.edge).toBe("oldest");
    const newest = stepRecent({ state: visits(C, B, A), current: A, delta: -1, isAlive: always });
    expect(newest.target).toBeNull();
    expect(newest.edge).toBe("newest");
  });

  it("puts the current place first when the list does not know it yet", () => {
    const step = stepRecent({ state: visits(C, B), current: A, delta: 1, isAlive: always });
    expect(step.target).toEqual(B);
    expect(names(endRecentCycle(step.state))).toEqual(["b:b-tab", "a:a-tab", "c:c-tab"]);
  });

  it("skips and prunes places that are gone", () => {
    const alive = (p: RecentPlace) => p.workspaceId !== "b";
    const step = stepRecent({ state: visits(C, B, A), current: A, delta: 1, isAlive: alive });
    expect(step.target).toEqual(C);
    expect(names(endRecentCycle(step.state))).toEqual(["c:c-tab", "a:a-tab"]);
  });

  it("has nowhere to go with one place", () => {
    const step = stepRecent({ state: EMPTY_RECENT, current: A, delta: 1, isAlive: always });
    expect(step.target).toBeNull();
    expect(step.position).toEqual({ index: 1, total: 1 });
  });
});

describe("pointAt", () => {
  it("puts the pointer on a place of the running cycle, where the cycle then ends", () => {
    const step = stepRecent({ state: visits(D, C, B, A), current: A, delta: 1, isAlive: always });
    const pointed = pointAt(step.state, 3);
    expect(names(endRecentCycle(pointed))).toEqual(["d:d-tab", "a:a-tab", "b:b-tab", "c:c-tab"]);
  });

  it("changes nothing without a cycle, or past the end of the order", () => {
    const state = visits(B, A);
    expect(pointAt(state, 1)).toBe(state);
    const step = stepRecent({ state, current: A, delta: 1, isAlive: always });
    expect(pointAt(step.state, 2)).toBe(step.state);
  });
});

describe("prunePlaces", () => {
  it("keeps the pointer on the same place when an earlier one goes", () => {
    const step = stepRecent({ state: visits(D, C, B, A), current: A, delta: 2, isAlive: always });
    const pruned = prunePlaces(step.state, (p) => p.workspaceId !== "b");
    expect(pruned.cycle?.order[pruned.cycle.at]).toEqual(C);
  });
});

describe("persistence", () => {
  it("round-trips the list", () => {
    const state = visits(C, place("b", null), A);
    expect(parseRecent(serializeRecent(state))).toEqual({ places: state.places, cycle: null });
  });

  it("reads anything broken as an empty list", () => {
    expect(parseRecent(null)).toEqual(EMPTY_RECENT);
    expect(parseRecent("{")).toEqual(EMPTY_RECENT);
    expect(parseRecent('{"a":1}')).toEqual(EMPTY_RECENT);
    expect(parseRecent('[{"serverId":1},{"serverId":"s","workspaceId":"w","tabId":null}]')).toEqual(
      { places: [{ serverId: "s", workspaceId: "w", tabId: null }], cycle: null },
    );
  });
});
