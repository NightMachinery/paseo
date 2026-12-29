// YPaseo fork: see YPASEO.md. Recency cycling, the DOM half (the model is recent.ts): `Cmd+N` and
// `[ [` go to older places, `Cmd+M`, `] ]` and `[ ]` to newer ones, the way a browser walks its
// tabs in most-recently-used order. A place is a workspace with the focused pane's focused tab.
//
// This file watches where the user is (the route and the layout store) and records each arrival,
// runs the two commands, and ends a cycle: for the Cmd chords when Cmd is released (or the window
// blurs, or a key or pointer move arrives without Cmd); for the bracket keys on the next key that
// is not a bracket, on a pointer press, or after BRACKET_CYCLE_MS without one. The list is kept in
// localStorage, so it survives a restart.
//
// The first Cmd+N goes to the older place at once. When it stays down, or a second press follows
// before Cmd is up, the places show as a list (ui/recent-list.web.tsx) around the current one, and
// further presses only move its mark: the app goes to the marked place when Cmd is released. The
// repeats of the key that opened the list are ignored, so holding it does not run through it.

import { create } from "zustand";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { useSessionStore } from "@/stores/session-store";
import { collectAllTabs } from "@/stores/workspace-layout-actions";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { buildWorkspaceTabPersistenceKey, type WorkspaceTab } from "@/workspace-tabs/model";
import { getEvilAppState, isWorkspaceShown, subscribeEvilAppState } from "../engine/app-state";
import { focusedTabIn } from "../engine/focus.web";
import { showEvilFeedback } from "../engine/store";
import {
  endRecentCycle,
  parseRecent,
  pointAt,
  samePlace,
  sameWorkspace,
  serializeRecent,
  stepRecent,
  visitPlace,
  type RecentCycle,
  type RecentPlace,
  type RecentState,
  type RecentStep,
} from "./recent";
import type { EvilCommandDefinition } from "./registry";

export const RECENT_STORAGE_KEY = "ypaseo.evil.recent-places";

/** How long after a bracket key (`[ [`, `] ]`, `[ ]`) the next one still continues the cycle. */
export const BRACKET_CYCLE_MS = 1200;

/** How long Cmd+N stays down before the list shows, when the key's repeats don't come first. */
const HOLD_MS = 300;

/** After a cycle ends, arrivals on the way to its place are not recorded for this long. */
const SETTLE_MS = 1000;

/** How long the place stays on the status line while cycling. */
const FEEDBACK_MS = 2500;

export const RECENT_TEXT = {
  oldest: "Oldest place",
  newest: "Newest place",
  alone: "No other place yet",
  place: (index: number, total: number, name: string) => `${index}/${total}  ${name}`,
} as const;

/** How a cycle ends: on Cmd's release (the Cmd chords), or when the bracket keys stop. */
type CycleKind = "held" | "brackets";

let state: RecentState = { places: [], cycle: null };
let loaded = false;
let cycleKind: CycleKind | null = null;
let bracketTimer: ReturnType<typeof setTimeout> | null = null;
/** Set right after a cycle ends: the place it ended on, until the app gets there. */
let settling: { target: RecentPlace; until: number } | null = null;
/** Whether the key that runs the command now holds Cmd (set by noteRecentKey). */
let keyHoldsCmd = false;
/** Whether that key is a repeat of one that is still down. */
let keyRepeats = false;
let holdTimer: ReturnType<typeof setTimeout> | null = null;
/** Whether the key now down was pressed with the list open; then its repeats move the mark. */
let pressedInList = false;

/** The open list: the cycle it shows, or null. */
export const useRecentList = create<{ cycle: RecentCycle | null }>(() => ({ cycle: null }));
export const RECENT_ROW_ATTRIBUTE = "data-ypaseo-recent-row";

const isListOpen = () => useRecentList.getState().cycle !== null;

function openList(): void {
  if (holdTimer) clearTimeout(holdTimer);
  holdTimer = null;
  const { cycle } = state;
  if (cycleKind === "held" && cycle && cycle.order.length > 1) useRecentList.setState({ cycle });
}

function closeList(): void {
  if (holdTimer) clearTimeout(holdTimer);
  holdTimer = null;
  if (isListOpen()) useRecentList.setState({ cycle: null });
}

function load(): void {
  if (loaded) return;
  loaded = true;
  try {
    state = parseRecent(localStorage.getItem(RECENT_STORAGE_KEY));
  } catch {
    state = { places: [], cycle: null };
  }
}

function save(): void {
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, serializeRecent(state));
  } catch {
    // Private mode or a full quota: the list lives for this session only.
  }
}

/** Where the user is now: the shown workspace and its focused main pane's tab; null off a
 * workspace (Settings, the home screen). */
function currentPlace(): RecentPlace | null {
  const workspace = getEvilAppState().workspace;
  if (!workspace || !isWorkspaceShown()) {
    return null;
  }
  return {
    serverId: workspace.serverId,
    workspaceId: workspace.workspaceId,
    tabId: focusedTabIn("main")?.tab.tabId ?? null,
  };
}

function workspaceKey(place: RecentPlace): string | null {
  return buildWorkspaceTabPersistenceKey(place);
}

function tabsOf(place: RecentPlace): WorkspaceTab[] | null {
  const key = workspaceKey(place);
  const layout = key ? useWorkspaceLayoutStore.getState().layoutByWorkspace[key] : undefined;
  return layout ? collectAllTabs(layout.root) : null;
}

/** Whether a place still exists: its workspace is listed and not archived, and its tab is open.
 * Unknown (not loaded yet) counts as alive. */
function isAlive(place: RecentPlace): boolean {
  const workspaces = useSessionStore.getState().sessions[place.serverId]?.workspaces;
  if (workspaces && workspaces.size > 0) {
    const workspace =
      workspaces.get(place.workspaceId) ??
      [...workspaces.values()].find((candidate) => candidate.id === place.workspaceId);
    if (!workspace || workspace.archivingAt) {
      return false;
    }
  }
  if (place.tabId === null) {
    return true;
  }
  const tabs = tabsOf(place);
  return tabs === null || tabs.some((tab) => tab.tabId === place.tabId);
}

export function workspaceName(place: RecentPlace): string {
  const workspaces = useSessionStore.getState().sessions[place.serverId]?.workspaces;
  const workspace = workspaces?.get(place.workspaceId);
  return workspace?.title || workspace?.name || place.workspaceId;
}

export function tabName(place: RecentPlace): string | null {
  const tab = tabsOf(place)?.find((candidate) => candidate.tabId === place.tabId);
  if (!tab) {
    return null;
  }
  const target = tab.target;
  if (target.kind === "agent") {
    const agent = useSessionStore.getState().sessions[place.serverId]?.agents.get(target.agentId);
    return agent?.title || "chat";
  }
  if (target.kind === "file") {
    return target.path.split("/").at(-1) ?? target.path;
  }
  if (target.kind === "changes_tree") return "changes";
  return target.kind.replaceAll("_", " ");
}

/** The places visited, most recent first (the current place leads); for the pickers' order. */
export function recentPlaces(): readonly RecentPlace[] {
  load();
  return state.places;
}

/** "my-project · chat": the workspace and the tab, for the status line. */
export function placeName(place: RecentPlace): string {
  const tab = tabName(place);
  return tab ? `${workspaceName(place)} · ${tab}` : workspaceName(place);
}

/** Records the place the user is at, unless a cycle runs or one just ended on its way there. */
function record(): void {
  const place = currentPlace();
  if (!place) {
    return;
  }
  if (settling) {
    const reached =
      sameWorkspace(place, settling.target) &&
      (place.tabId === null || place.tabId === settling.target.tabId);
    if (!reached && performance.now() < settling.until) {
      return;
    }
    settling = null;
  }
  const next = visitPlace(state, place);
  if (next !== state) {
    state = next;
    save();
  }
}

function clearBracketTimer(): void {
  if (bracketTimer) {
    clearTimeout(bracketTimer);
    bracketTimer = null;
  }
}

/** Ends a running cycle: the place it stands on becomes the most recent. With the list open, that
 * is the marked place, and the app goes there now. */
export function endRecentPlacesCycle(): void {
  const wasOpen = isListOpen();
  closeList();
  if (!state.cycle) {
    cycleKind = null;
    return;
  }
  const target = state.cycle.order[state.cycle.at] ?? null;
  state = endRecentCycle(state);
  cycleKind = null;
  clearBracketTimer();
  settling = target ? { target, until: performance.now() + SETTLE_MS } : null;
  save();
  const shown = currentPlace();
  // Off a workspace, another command took the user elsewhere meanwhile (a new workspace, say).
  if (wasOpen && target && shown && !samePlace(shown, target)) goTo(target);
  record();
}

/** Leaves the list for the place the cycle started from. */
function cancelList(): void {
  state = pointAt(state, 0);
  endRecentPlacesCycle();
}

const LIST_MOVES: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1, j: 1, k: -1 };

/** A key that only means something in the open list, with Cmd still down. True: it was one. */
export function recentListKey({ key, metaKey }: { key: string; metaKey: boolean }): boolean {
  if (!isListOpen() || !metaKey) return false;
  if (key === "Escape") cancelList();
  else if (key === "Enter") endRecentPlacesCycle();
  else if (Object.hasOwn(LIST_MOVES, key)) moveMark(LIST_MOVES[key]);
  else return false;
  return true;
}

function moveMark(delta: number): void {
  state = stepRecent({ state, current: null, delta, isAlive }).state;
  useRecentList.setState({ cycle: state.cycle });
}

/** A press on a row goes to its place, and one beside the list leaves it. */
function onPointerDown(event: PointerEvent): void {
  if (!isListOpen()) return endRecentPlacesCycle();
  const row = (event.target as Element).closest(`[${RECENT_ROW_ATTRIBUTE}]`);
  if (!row) return cancelList();
  state = pointAt(state, Number(row.getAttribute(RECENT_ROW_ATTRIBUTE)));
  endRecentPlacesCycle();
}

/**
 * Tells the cycle about a key evil is about to read (engine/controller.web.ts): a key without Cmd
 * ends a Cmd cycle, a key that is not a bracket ends a bracket cycle.
 */
export function noteRecentKey(stroke: string, event: { metaKey: boolean; repeat?: boolean }): void {
  keyHoldsCmd = event.metaKey;
  keyRepeats = event.repeat === true;
  if (cycleKind === "held" && !event.metaKey) {
    endRecentPlacesCycle();
  } else if (cycleKind === "brackets" && stroke !== "[" && stroke !== "]") {
    endRecentPlacesCycle();
  }
}

function onKeyUp(event: KeyboardEvent): void {
  if (cycleKind === "held" && (event.key === "Meta" || !event.metaKey)) {
    endRecentPlacesCycle();
  }
}

function onPointerMove(event: PointerEvent): void {
  if (cycleKind === "held" && !event.metaKey) {
    endRecentPlacesCycle();
  }
}

function goTo(place: RecentPlace): void {
  const key = workspaceKey(place);
  if (key && place.tabId) {
    useWorkspaceLayoutStore.getState().focusTab(key, place.tabId);
  }
  const shown = getEvilAppState().workspace;
  if (!isWorkspaceShown() || !shown || !sameWorkspace({ ...shown, tabId: null }, place)) {
    navigateToWorkspace({ serverId: place.serverId, workspaceId: place.workspaceId });
  }
}

function report(step: RecentStep): void {
  const place = step.state.cycle?.order[step.state.cycle.at] ?? null;
  if (!step.target) {
    if (step.position.total <= 1) showEvilFeedback(RECENT_TEXT.alone);
    else showEvilFeedback(step.edge === "newest" ? RECENT_TEXT.newest : RECENT_TEXT.oldest);
    return;
  }
  const edge = step.edge === "oldest" ? ` · ${RECENT_TEXT.oldest}` : "";
  const name = place ? placeName(place) : "";
  showEvilFeedback(
    `${RECENT_TEXT.place(step.position.index, step.position.total, name)}${edge}`,
    FEEDBACK_MS,
  );
}

/** Cmd+N or Cmd+M while Cmd has been down since an earlier one: the list, whose mark they move. */
function stepInList(delta: number): void {
  const isOpen = isListOpen();
  openList();
  if (!keyRepeats) pressedInList = true;
  else if (!isOpen || !pressedInList) return;
  if (isListOpen()) moveMark(delta);
}

/** One step older (delta > 0) or newer (delta < 0) through the places. */
function runRecent(delta: number): boolean {
  load();
  const kind: CycleKind = keyHoldsCmd ? "held" : "brackets";
  if (kind === "held" && cycleKind === "held") {
    stepInList(delta);
    return true;
  }
  // Left over from a press that went elsewhere, or whose list was left with Escape.
  if (kind === "held" && keyRepeats) return true;
  if (cycleKind && cycleKind !== kind) {
    endRecentPlacesCycle();
  }
  const current = currentPlace();
  // Navigation keeps the mode (engine/keep-normal.web.ts): from Insert the caret follows into the
  // arriving composer, from Normal the composer stays left and selected.
  if (!current && !state.cycle) {
    // Off a workspace (Settings): back to the most recent place, no cycle.
    const front = state.places.find(isAlive);
    if (!front) {
      showEvilFeedback(RECENT_TEXT.alone);
      return true;
    }
    goTo(front);
    showEvilFeedback(RECENT_TEXT.place(1, state.places.length, placeName(front)), FEEDBACK_MS);
    return true;
  }
  const step = stepRecent({ state, current, delta, isAlive });
  state = step.state;
  cycleKind = kind;
  clearBracketTimer();
  if (kind === "brackets") {
    bracketTimer = setTimeout(endRecentPlacesCycle, BRACKET_CYCLE_MS);
  } else {
    pressedInList = false;
    holdTimer = setTimeout(openList, HOLD_MS);
  }
  if (step.target) {
    goTo(step.target);
  }
  report(step);
  return true;
}

/** Starts recording arrivals and listening for the end of a cycle; returns the stop function. */
export function attachRecentPlaces(): () => void {
  load();
  record();
  const stopLayout = useWorkspaceLayoutStore.subscribe(record);
  const stopApp = subscribeEvilAppState(record);
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("blur", endRecentPlacesCycle);
  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("pointermove", onPointerMove, true);
  return () => {
    endRecentPlacesCycle();
    stopLayout();
    stopApp();
    window.removeEventListener("keyup", onKeyUp, true);
    window.removeEventListener("blur", endRecentPlacesCycle);
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("pointermove", onPointerMove, true);
  };
}

export const RECENT_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "recent-older",
    label: "Older place (most recently used)",
    description:
      "The workspace and tab you were at before this one. Hold Cmd+N for a list of them: n and m " +
      "move in it, and letting go of Cmd goes there. [ [ in quick succession keeps going back. " +
      "Separate presses toggle between the last two.",
    aliases: ["back", "previous tab", "recent", "mru", "alt tab"],
    repeatable: true,
    run: (count) => runRecent(count),
  },
  {
    id: "recent-newer",
    label: "Newer place (most recently used)",
    description: "Back towards the place a cycle of Cmd+N or [ [ started from.",
    aliases: ["forward", "next tab", "recent", "mru"],
    repeatable: true,
    run: (count) => runRecent(-count),
  },
];
