// YPaseo fork: see YPASEO.md ("Workspace switcher"). The phone's workspace switcher, the pure
// half: which workspaces it offers, in most-recently-used order, built on the desktop's recency
// model (evil/commands/recent.ts). Places here are whole workspaces, so their tabId is always
// null. store.ts holds the live state; workspace-switcher.tsx draws the button and the ladder.
//
// - Arriving at a workspace moves it to the front (visitPlace), except while the ladder is open.
// - A tap goes to the second place, the last workspace, and moves it to the front at once, so
//   separate taps toggle between the last two (Alt-Tab).
// - Opening the ladder starts a cycle: the order freezes while the finger walks it. Releasing on a
//   row ends the cycle on that row, which moves it to the front; releasing back on the button
//   ends it on row 0, the workspace you are in, so nothing moves.
import {
  endRecentCycle,
  prunePlaces,
  stepRecent,
  visitPlace,
  type RecentPlace,
  type RecentState,
} from "../evil/commands/recent";

/** How many rows the ladder shows, the workspace you are in included. */
export const LADDER_ROWS = 10;

export interface SwitcherState {
  recent: RecentState;
  /** Per workspace (placeKey): when you were last in it, epoch ms. */
  seenAt: Readonly<Record<string, number>>;
  /** Per workspace: the name it had when last listed, for hosts that are not connected. */
  names: Readonly<Record<string, string>>;
}

export const EMPTY_SWITCHER: SwitcherState = {
  recent: { places: [], cycle: null },
  seenAt: {},
  names: {},
};

export type IsAlive = (place: RecentPlace) => boolean;

export function placeKey(place: { serverId: string; workspaceId: string }): string {
  return `${place.serverId}:${place.workspaceId}`;
}

export function workspacePlace(selection: { serverId: string; workspaceId: string }): RecentPlace {
  return { serverId: selection.serverId, workspaceId: selection.workspaceId, tabId: null };
}

/**
 * You are in this workspace now. The workspace you were in before is stamped as left now, so
 * "how long ago" counts from when you left it.
 */
export function recordArrival(
  state: SwitcherState,
  place: RecentPlace,
  now: number,
  name?: string,
): SwitcherState {
  const recent = visitPlace(state.recent, place);
  const key = placeKey(place);
  const names = name && state.names[key] !== name ? { ...state.names, [key]: name } : state.names;
  if (recent === state.recent) {
    return names === state.names ? state : { ...state, names };
  }
  const left = state.recent.places[0];
  const seenAt: Record<string, number> = { ...state.seenAt, [key]: now };
  if (left) seenAt[placeKey(left)] = now;
  return { recent, seenAt: trimToPlaces(seenAt, recent.places), names };
}

function trimToPlaces<T>(
  record: Record<string, T>,
  places: readonly RecentPlace[],
): Record<string, T> {
  const kept = new Set(places.map(placeKey));
  const out: Record<string, T> = {};
  for (const [key, value] of Object.entries(record)) {
    if (kept.has(key)) out[key] = value;
  }
  return out;
}

/** The workspace a tap goes to: the most recent one other than where you are. */
export function lastWorkspace(
  state: SwitcherState,
  current: RecentPlace | null,
  isAlive: IsAlive,
): RecentPlace | null {
  const places = state.recent.places.filter(isAlive);
  return places.find((place) => !current || placeKey(place) !== placeKey(current)) ?? null;
}

/** A tap: where to go, and the list with that workspace already in front. */
export function tapSwitch(
  state: SwitcherState,
  current: RecentPlace | null,
  isAlive: IsAlive,
  now: number,
): { state: SwitcherState; target: RecentPlace | null } {
  const step = stepRecent({ state: state.recent, current, delta: 1, isAlive });
  if (!step.target) {
    return { state: { ...state, recent: endRecentCycle(step.state) }, target: null };
  }
  const recent = endRecentCycle(step.state);
  const seenAt: Record<string, number> = { ...state.seenAt, [placeKey(step.target)]: now };
  if (current) seenAt[placeKey(current)] = now;
  return { state: { ...state, recent, seenAt }, target: step.target };
}

/** Opens the ladder: freezes the order with the workspace you are in as row 0. */
export function openLadder(
  state: SwitcherState,
  current: RecentPlace | null,
  isAlive: IsAlive,
): SwitcherState {
  if (state.recent.cycle) return state;
  const step = stepRecent({ state: state.recent, current, delta: 0, isAlive });
  return { ...state, recent: step.state };
}

/** The ladder's rows, bottom (row 0, where you are) to top. Empty when no ladder is open. */
export function ladderRows(state: SwitcherState): readonly RecentPlace[] {
  return state.recent.cycle?.order.slice(0, LADDER_ROWS) ?? [];
}

/**
 * Closes the ladder on a row (null or 0: stay where you are). Returns where to go, or null when
 * the row is the workspace you are in.
 */
export function closeLadder(
  state: SwitcherState,
  row: number | null,
  now: number,
): { state: SwitcherState; target: RecentPlace | null } {
  const cycle = state.recent.cycle;
  if (!cycle) return { state, target: null };
  const at = row === null ? 0 : Math.min(Math.max(row, 0), cycle.order.length - 1);
  const target = at > 0 ? (cycle.order[at] ?? null) : null;
  const recent = endRecentCycle({ ...state.recent, cycle: { ...cycle, at } });
  if (!target) return { state: { ...state, recent }, target: null };
  const here = cycle.order[0];
  const seenAt: Record<string, number> = { ...state.seenAt, [placeKey(target)]: now };
  if (here) seenAt[placeKey(here)] = now;
  return { state: { ...state, recent, seenAt }, target };
}

/** Drops workspaces that are gone (archived, deleted). */
export function pruneSwitcher(state: SwitcherState, isAlive: IsAlive): SwitcherState {
  const recent = prunePlaces(state.recent, isAlive);
  if (recent === state.recent) return state;
  return {
    recent,
    seenAt: trimToPlaces({ ...state.seenAt }, recent.places),
    names: trimToPlaces({ ...state.names }, recent.places),
  };
}

function numberRecord(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof value !== "object" || value === null) return out;
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "number" && Number.isFinite(item)) out[key] = item;
  }
  return out;
}

function stringRecord(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof value !== "object" || value === null) return out;
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") out[key] = item;
  }
  return out;
}

export function serializeSwitcher(state: SwitcherState): string {
  return JSON.stringify({
    places: state.recent.places.map((place) => ({
      serverId: place.serverId,
      workspaceId: place.workspaceId,
    })),
    seenAt: state.seenAt,
    names: state.names,
  });
}

/** The stored state read back; anything unreadable gives the empty state. */
export function parseSwitcher(text: string | null): SwitcherState {
  if (!text) return EMPTY_SWITCHER;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null) return EMPTY_SWITCHER;
    const rawPlaces: unknown = Reflect.get(value, "places");
    if (!Array.isArray(rawPlaces)) return EMPTY_SWITCHER;
    const places: RecentPlace[] = [];
    for (const item of rawPlaces) {
      if (typeof item !== "object" || item === null) continue;
      const serverId: unknown = Reflect.get(item, "serverId");
      const workspaceId: unknown = Reflect.get(item, "workspaceId");
      if (typeof serverId === "string" && typeof workspaceId === "string") {
        places.push({ serverId, workspaceId, tabId: null });
      }
    }
    return {
      recent: { places, cycle: null },
      seenAt: trimToPlaces(numberRecord(Reflect.get(value, "seenAt")), places),
      names: trimToPlaces(stringRecord(Reflect.get(value, "names")), places),
    };
  } catch {
    return EMPTY_SWITCHER;
  }
}
