// YPaseo fork: see YPASEO.md ("Workspace switcher"). The phone's workspace switcher, the live
// half: the recency list (model.ts) kept in memory and in AsyncStorage, fed by the route through
// useWorkspaceSwitcherRecorder (mounted once in the root layout), and the actions the button runs.
// The native counterpart of evil/commands/recent-places.web.ts, by workspace instead of by tab.
import { useEffect, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { isNative } from "@/constants/platform";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { useSessionStore, type WorkspaceDescriptor } from "@/stores/session-store";
import type { RecentPlace } from "../evil/commands/recent";
import {
  closeLadder,
  EMPTY_SWITCHER,
  openLadder,
  parseSwitcher,
  pruneSwitcher,
  recordArrival,
  serializeSwitcher,
  tapSwitch,
  workspacePlace,
  type SwitcherState,
} from "./model";

export const SWITCHER_STORAGE_KEY = "ypaseo.ws-switcher.recent";

let state: SwitcherState = EMPTY_SWITCHER;
let loadStarted = false;
/** Arrivals that came before the stored list was read; replayed on top of it. */
let early: { place: RecentPlace; at: number; name?: string }[] = [];
let loaded = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function setState(next: SwitcherState): void {
  if (next === state) return;
  state = next;
  emit();
  if (loaded) {
    void AsyncStorage.setItem(SWITCHER_STORAGE_KEY, serializeSwitcher(state)).catch(() => {});
  }
}

async function readStored(): Promise<void> {
  let text: string | null = null;
  try {
    text = await AsyncStorage.getItem(SWITCHER_STORAGE_KEY);
  } catch {
    // Unreadable storage: start empty.
  }
  let next = parseSwitcher(text);
  for (const arrival of early) next = recordArrival(next, arrival.place, arrival.at, arrival.name);
  early = [];
  loaded = true;
  setState(next);
}

function load(): void {
  if (loadStarted) return;
  loadStarted = true;
  void readStored();
}

function subscribe(listener: () => void): () => void {
  load();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getState(): SwitcherState {
  return state;
}

export function useSwitcherState(): SwitcherState {
  return useSyncExternalStore(subscribe, getState, getState);
}

type Sessions = ReturnType<typeof useSessionStore.getState>["sessions"];

/** The workspace's descriptor; undefined while its host's list is not loaded, null when the list
 * has no such workspace. */
export function findWorkspace(
  place: { serverId: string; workspaceId: string },
  sessions: Sessions = useSessionStore.getState().sessions,
): WorkspaceDescriptor | null | undefined {
  const workspaces = sessions[place.serverId]?.workspaces;
  if (!workspaces || workspaces.size === 0) return undefined;
  return (
    workspaces.get(place.workspaceId) ??
    [...workspaces.values()].find((candidate) => candidate.id === place.workspaceId) ??
    null
  );
}

/** Whether a workspace still exists and is not being archived. Unknown (host not loaded) counts
 * as alive. */
export function isWorkspaceAlive(place: RecentPlace): boolean {
  const workspace = findWorkspace(place);
  return workspace === undefined || (workspace !== null && !workspace.archivingAt);
}

export function workspaceDisplayName(workspace: WorkspaceDescriptor): string {
  return workspace.title || workspace.name;
}

function record(place: RecentPlace, name?: string): void {
  const at = Date.now();
  if (!loaded) {
    early.push({ place, at, name });
    load();
    return;
  }
  setState(recordArrival(state, place, at, name));
}

function goTo(place: RecentPlace): void {
  navigateToWorkspace({ serverId: place.serverId, workspaceId: place.workspaceId });
}

/** Where you are: the front of the list. */
export function currentPlace(from: SwitcherState = state): RecentPlace | null {
  return from.recent.places[0] ?? null;
}

/** A tap on the button: to the last workspace. Returns whether it went anywhere. */
export function switchToLastWorkspace(): boolean {
  const tap = tapSwitch(
    pruneSwitcher(state, isWorkspaceAlive),
    currentPlace(),
    isWorkspaceAlive,
    Date.now(),
  );
  setState(tap.state);
  if (tap.target) goTo(tap.target);
  return tap.target !== null;
}

/** The ladder opens: the order freezes. */
export function beginLadder(): void {
  setState(openLadder(pruneSwitcher(state, isWorkspaceAlive), currentPlace(), isWorkspaceAlive));
}

/** The ladder closes on a row (null: stay). */
export function endLadder(row: number | null): void {
  const closed = closeLadder(state, row, Date.now());
  setState(closed.state);
  if (closed.target) goTo(closed.target);
}

/**
 * Records each workspace the app shows, on Android and iOS. Mount once, where the active
 * workspace selection is known (the root layout).
 */
export function useWorkspaceSwitcherRecorder(
  selection: { serverId: string; workspaceId: string } | null,
): void {
  const serverId = isNative ? (selection?.serverId ?? null) : null;
  const workspaceId = isNative ? (selection?.workspaceId ?? null) : null;
  const name = useSessionStore((store) => {
    if (!serverId || !workspaceId) return null;
    const workspace = findWorkspace({ serverId, workspaceId }, store.sessions);
    return workspace ? workspaceDisplayName(workspace) : null;
  });
  useEffect(() => {
    if (!serverId || !workspaceId) return;
    record(workspacePlace({ serverId, workspaceId }), name ?? undefined);
  }, [serverId, workspaceId, name]);
}
