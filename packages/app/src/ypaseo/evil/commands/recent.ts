// YPaseo fork: see YPASEO.md. Recency cycling, the pure half: a most-recently-used list of
// places, the way a browser's Cmd+N / Cmd+M walk its tabs. A **place** is a workspace together
// with the tab focused in its focused pane. The DOM half (recent-places.web.ts) watches where the user
// is, runs the keys, and ends a cycle when Cmd is released or the bracket keys stop.
//
// The rules:
// - Arriving at a place by any means moves it to the front, except during a cycle.
// - A cycle freezes the order and walks a pointer through it: older, newer, clamped at the ends.
// - When the cycle ends, the place the pointer stands on moves to the front. So separate presses
//   of `older` toggle between the last two places.
// - Places that are gone (closed tab, archived workspace) are skipped and pruned.

export interface RecentPlace {
  serverId: string;
  workspaceId: string;
  /** The focused pane's focused tab; null while the workspace shows none yet. */
  tabId: string | null;
}

/** How many places the list keeps. */
export const RECENT_CAP = 50;

export interface RecentCycle {
  order: readonly RecentPlace[];
  /** Where the pointer stands in order; 0 is the place the cycle started from. */
  at: number;
}

export interface RecentState {
  places: readonly RecentPlace[];
  cycle: RecentCycle | null;
}

export const EMPTY_RECENT: RecentState = { places: [], cycle: null };

export function sameWorkspace(a: RecentPlace, b: RecentPlace): boolean {
  return a.serverId === b.serverId && a.workspaceId === b.workspaceId;
}

export function samePlace(a: RecentPlace, b: RecentPlace): boolean {
  return sameWorkspace(a, b) && a.tabId === b.tabId;
}

/** The list with the place in front (moved there if it was further back), capped. */
function toFront(places: readonly RecentPlace[], place: RecentPlace): RecentPlace[] {
  return [place, ...places.filter((other) => !samePlace(other, place))].slice(0, RECENT_CAP);
}

/**
 * The user arrived at a place. A workspace shows no tab for a moment after it opens, so a place
 * without a tab and one with a tab in the same workspace as the front entry are one arrival: the
 * front entry keeps (or gains) the tab.
 */
export function visitPlace(state: RecentState, place: RecentPlace): RecentState {
  if (state.cycle) {
    return state;
  }
  const front = state.places[0];
  if (front && sameWorkspace(front, place)) {
    if (place.tabId === null || front.tabId === place.tabId) {
      return state;
    }
    if (front.tabId === null) {
      return { ...state, places: toFront(state.places.slice(1), place) };
    }
  }
  return { ...state, places: toFront(state.places, place) };
}

/** Drops the places that are gone, from the list and from a running cycle's order. */
export function prunePlaces(
  state: RecentState,
  isAlive: (place: RecentPlace) => boolean,
): RecentState {
  const places = state.places.filter(isAlive);
  if (!state.cycle) {
    return places.length === state.places.length ? state : { ...state, places };
  }
  const { order, at } = state.cycle;
  const kept = order.filter(isAlive);
  const before = order.slice(0, at + 1).filter(isAlive).length;
  return { places, cycle: { order: kept, at: Math.max(0, before - 1) } };
}

export type RecentEdge = "oldest" | "newest";

export interface RecentStep {
  state: RecentState;
  /** Where to go; null when the pointer did not move. */
  target: RecentPlace | null;
  /** Set when the step ran into an end of the list. */
  edge: RecentEdge | null;
  /** The pointer's place in the frozen order, 1-based, and the order's length. */
  position: { index: number; total: number };
}

/**
 * Moves the pointer `delta` places (positive: older, negative: newer), starting a cycle from
 * `current` when none runs. Places that are gone are pruned first.
 */
export function stepRecent(input: {
  state: RecentState;
  current: RecentPlace | null;
  delta: number;
  isAlive: (place: RecentPlace) => boolean;
}): RecentStep {
  let state = input.state;
  if (!state.cycle) {
    const seen = input.current ? visitPlace(state, input.current) : state;
    state = { places: seen.places, cycle: { order: seen.places, at: 0 } };
  }
  state = prunePlaces(state, input.isAlive);
  const cycle = state.cycle ?? { order: [], at: 0 };
  const last = cycle.order.length - 1;
  const wanted = cycle.at + input.delta;
  const at = Math.min(Math.max(wanted, 0), Math.max(last, 0));
  let edge: RecentEdge | null = null;
  if (wanted > last) edge = "oldest";
  else if (wanted < 0) edge = "newest";
  const moved = at !== cycle.at && cycle.order.length > 0;
  return {
    state: { ...state, cycle: { order: cycle.order, at } },
    target: moved ? cycle.order[at] : null,
    edge,
    position: { index: at + 1, total: cycle.order.length },
  };
}

/** Puts a running cycle's pointer on one place of its order. */
export function pointAt(state: RecentState, at: number): RecentState {
  if (!state.cycle?.order[at]) return state;
  return { ...state, cycle: { ...state.cycle, at } };
}

/** Ends a running cycle: the place the pointer stands on moves to the front. */
export function endRecentCycle(state: RecentState): RecentState {
  if (!state.cycle) {
    return state;
  }
  const place = state.cycle.order[state.cycle.at];
  return { places: place ? toFront(state.places, place) : state.places, cycle: null };
}

function isPlace(value: unknown): value is RecentPlace {
  if (typeof value !== "object" || value === null) return false;
  const serverId: unknown = Reflect.get(value, "serverId");
  const workspaceId: unknown = Reflect.get(value, "workspaceId");
  const tabId: unknown = Reflect.get(value, "tabId");
  return (
    typeof serverId === "string" &&
    typeof workspaceId === "string" &&
    (tabId === null || typeof tabId === "string")
  );
}

/** The list as stored (JSON, places only). */
export function serializeRecent(state: RecentState): string {
  return JSON.stringify(state.places);
}

/** The list read back; anything unreadable gives an empty list. */
export function parseRecent(text: string | null): RecentState {
  if (!text) {
    return EMPTY_RECENT;
  }
  try {
    const value: unknown = JSON.parse(text);
    if (!Array.isArray(value)) {
      return EMPTY_RECENT;
    }
    const places = value.filter(isPlace).map((place) => ({
      serverId: place.serverId,
      workspaceId: place.workspaceId,
      tabId: place.tabId,
    }));
    return { places: places.slice(0, RECENT_CAP), cycle: null };
  } catch {
    return EMPTY_RECENT;
  }
}
