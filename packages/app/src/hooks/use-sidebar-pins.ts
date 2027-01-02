import { useHostFeatureMap } from "@/runtime/host-features";
import { compareCodeUnits, planPinSortKeys } from "@/utils/pin-sort-key";
import { hasVisibleOrderChanged, mergeWithRemainder } from "@/utils/sidebar-reorder";
import { useMemo, useRef } from "react";
import { shallow } from "zustand/shallow";
import { useStoreWithEqualityFn } from "zustand/traditional";
import type {
  SidebarProjectEntry,
  SidebarWorkspacePlacement,
} from "@/hooks/use-sidebar-workspaces-list";
import { applyStoredOrdering } from "@/hooks/sidebar-workspaces-view-model";
import { useSessionStore } from "@/stores/session-store";

export interface PinnedSidebarKeys {
  pinnedWorkspaceKeys: string[];
  // workspaceKey -> pinnedAt ISO string, used to order by recency.
  pinnedAtByKey: Record<string, string>;
  pinnedSortKeyByKey?: Record<string, string>;
  syncedHostIds?: ReadonlySet<string>;
}

export interface PinnedSidebarGroups {
  // Individually pinned chats, hoisted into the Pinned section and removed from their
  // project below. Most recently pinned first.
  pinnedChats: SidebarWorkspacePlacement[];
  allPinnedChats: SidebarWorkspacePlacement[];
  effectiveSortKeyByKey: ReadonlyMap<string, string>;
  syncedHostIds: ReadonlySet<string>;
  // Everything else, with pinned chats removed. Feeds the draggable project list.
  unpinnedProjects: SidebarProjectEntry[];
  // Workspaces that belong to no project, with pinned chats removed. Feeds the No project group.
  unpinnedUnownedWorkspaces: SidebarWorkspacePlacement[];
}

/** What the sidebar can pin from: each project's workspaces and the ones with no project. */
export interface PinnableSidebarWorkspaces {
  projects: SidebarProjectEntry[];
  unownedWorkspaces: SidebarWorkspacePlacement[];
}

function eachPinnableWorkspace(input: PinnableSidebarWorkspaces): SidebarWorkspacePlacement[] {
  return [...input.projects.flatMap((project) => project.workspaces), ...input.unownedWorkspaces];
}

function projectWithoutPinnedWorkspaces(
  project: SidebarProjectEntry,
  pinnedWorkspaceKeys: ReadonlySet<string>,
): SidebarProjectEntry {
  const workspaces = project.workspaces.filter(
    (workspace) => !pinnedWorkspaceKeys.has(workspace.workspaceKey),
  );
  // Keep the project even when every chat moved to Pinned. The project row owns
  // its settings and new-workspace actions; chats are not its ownership boundary.
  return workspaces.length === project.workspaces.length ? project : { ...project, workspaces };
}

function buildPinnedSidebarKeys(
  placements: readonly SidebarWorkspacePlacement[],
  workspaceMaps: ReadonlyMap<
    string,
    ReadonlyMap<string, { pinnedAt?: string | null; pinnedSortKey?: string }>
  >,
): PinnedSidebarKeys {
  const pinnedWorkspaceKeys: string[] = [];
  const pinnedAtByKey: Record<string, string> = {};
  const pinnedSortKeyByKey: Record<string, string> = {};

  for (const placement of placements) {
    const workspace = workspaceMaps.get(placement.serverId)?.get(placement.workspaceId);
    if (workspace?.pinnedAt) {
      pinnedWorkspaceKeys.push(placement.workspaceKey);
      pinnedAtByKey[placement.workspaceKey] = workspace.pinnedAt;
      if (workspace.pinnedSortKey !== undefined)
        pinnedSortKeyByKey[placement.workspaceKey] = workspace.pinnedSortKey;
    }
  }
  return { pinnedWorkspaceKeys, pinnedAtByKey, pinnedSortKeyByKey };
}

function arePinnedSidebarKeysEqual(left: PinnedSidebarKeys, right: PinnedSidebarKeys): boolean {
  if (left.pinnedWorkspaceKeys.length !== right.pinnedWorkspaceKeys.length) {
    return false;
  }
  for (let index = 0; index < left.pinnedWorkspaceKeys.length; index += 1) {
    const workspaceKey = left.pinnedWorkspaceKeys[index];
    if (
      workspaceKey !== right.pinnedWorkspaceKeys[index] ||
      (workspaceKey &&
        (left.pinnedAtByKey[workspaceKey] !== right.pinnedAtByKey[workspaceKey] ||
          left.pinnedSortKeyByKey?.[workspaceKey] !== right.pinnedSortKeyByKey?.[workspaceKey]))
    ) {
      return false;
    }
  }
  return true;
}

const EMPTY_WORKSPACE_MAPS: Array<ReadonlyMap<
  string,
  { pinnedAt?: string | null; pinnedSortKey?: string }
> | null> = [];

export function usePinnedSidebarKeys(
  pinnable: PinnableSidebarWorkspaces,
  options?: { enabled?: boolean },
): PinnedSidebarKeys {
  const enabled = options?.enabled !== false;
  const previousKeysRef = useRef<PinnedSidebarKeys>({
    pinnedWorkspaceKeys: [],
    pinnedAtByKey: {},
  });
  const { projects, unownedWorkspaces } = pinnable;
  const placements = useMemo(
    () => eachPinnableWorkspace({ projects, unownedWorkspaces }),
    [projects, unownedWorkspaces],
  );
  const serverIds = useMemo(
    () => Array.from(new Set(placements.map((workspace) => workspace.serverId))),
    [placements],
  );
  const supportsPinSortKeys = useHostFeatureMap(serverIds, "workspacePinSortKeys");
  const syncedHostIds = useMemo(
    () => new Set(serverIds.filter((serverId) => supportsPinSortKeys.get(serverId))),
    [serverIds, supportsPinSortKeys],
  );
  const workspaceMaps = useStoreWithEqualityFn(
    useSessionStore,
    (state) =>
      enabled
        ? serverIds.map((serverId) => state.sessions[serverId]?.workspaces ?? null)
        : EMPTY_WORKSPACE_MAPS,
    shallow,
  );
  return useMemo(() => {
    if (!enabled) {
      return previousKeysRef.current;
    }
    const workspaceMapByServerId = new Map<
      string,
      ReadonlyMap<string, { pinnedAt?: string | null; pinnedSortKey?: string }>
    >();
    for (let index = 0; index < serverIds.length; index += 1) {
      const serverId = serverIds[index];
      const workspaceMap = workspaceMaps[index];
      if (serverId && workspaceMap) {
        workspaceMapByServerId.set(serverId, workspaceMap);
      }
    }
    const nextKeys = {
      ...buildPinnedSidebarKeys(placements, workspaceMapByServerId),
      syncedHostIds,
    };
    if (
      previousKeysRef.current.syncedHostIds === syncedHostIds &&
      arePinnedSidebarKeysEqual(previousKeysRef.current, nextKeys)
    ) {
      return previousKeysRef.current;
    }
    previousKeysRef.current = nextKeys;
    return nextKeys;
  }, [enabled, placements, serverIds, syncedHostIds, workspaceMaps]);
}

// Splits the sidebar into a dedicated Pinned section (chats) and the regular list below.
// Pinned chats are ordered most-recently-pinned first.
export function splitPinnedSidebarGroups(
  input: PinnableSidebarWorkspaces & {
    keys: PinnedSidebarKeys;
    pinnedWorkspaceOrder: string[];
    allProjects?: SidebarProjectEntry[];
    allUnownedWorkspaces?: SidebarWorkspacePlacement[];
    syncedHostIds?: ReadonlySet<string>;
  },
): PinnedSidebarGroups {
  const { projects, unownedWorkspaces, keys, pinnedWorkspaceOrder } = input;
  const allProjects = input.allProjects ?? projects;
  const allUnownedWorkspaces = input.allUnownedWorkspaces ?? unownedWorkspaces;
  const syncedHostIds = input.syncedHostIds ?? keys.syncedHostIds ?? new Set<string>();
  const effectiveSortKeyByKey = new Map<string, string>();
  if (keys.pinnedWorkspaceKeys.length === 0) {
    return {
      pinnedChats: [],
      allPinnedChats: [],
      effectiveSortKeyByKey,
      syncedHostIds,
      unpinnedProjects: projects,
      unpinnedUnownedWorkspaces: unownedWorkspaces,
    };
  }
  const pinnedWorkspaceKeys = new Set(keys.pinnedWorkspaceKeys);
  const allPins = eachPinnableWorkspace({
    projects: allProjects,
    unownedWorkspaces: allUnownedWorkspaces,
  }).filter((workspace) => {
    const id = workspace.workspaceKey;
    if (!pinnedWorkspaceKeys.has(id)) return false;
    const sortKey = syncedHostIds.has(workspace.serverId)
      ? keys.pinnedSortKeyByKey?.[id]
      : undefined;
    effectiveSortKeyByKey.set(id, sortKey ?? keys.pinnedAtByKey[id]!);
    return true;
  });
  allPins.sort(
    (a, b) =>
      compareCodeUnits(
        effectiveSortKeyByKey.get(b.workspaceKey)!,
        effectiveSortKeyByKey.get(a.workspaceKey)!,
      ) || compareCodeUnits(a.workspaceKey, b.workspaceKey),
  );
  const isSynced = (workspace: SidebarWorkspacePlacement) => syncedHostIds.has(workspace.serverId);
  let allPinnedChats = allPins;
  if (allPins.some((workspace) => !isSynced(workspace))) {
    // Saved device order places older hosts' slots. Fill the remaining slots with
    // the shared order, so device preferences cannot reorder the synced pins.
    const slots = applyStoredOrdering({
      items: allPins,
      storedOrder: pinnedWorkspaceOrder,
      getKey: (workspace) => workspace.workspaceKey,
    });
    const synced = allPins.filter(isSynced);
    let next = 0;
    allPinnedChats = slots.map((workspace) => (isSynced(workspace) ? synced[next++]! : workspace));
  }

  const visible = new Set(eachPinnableWorkspace(input).map(({ workspaceKey }) => workspaceKey));
  return {
    pinnedChats: allPinnedChats.filter(({ workspaceKey }) => visible.has(workspaceKey)),
    allPinnedChats,
    effectiveSortKeyByKey,
    syncedHostIds,
    unpinnedUnownedWorkspaces: unownedWorkspaces.some(({ workspaceKey }) =>
      pinnedWorkspaceKeys.has(workspaceKey),
    )
      ? unownedWorkspaces.filter(({ workspaceKey }) => !pinnedWorkspaceKeys.has(workspaceKey))
      : unownedWorkspaces,
    unpinnedProjects: projects.map((project) =>
      projectWithoutPinnedWorkspaces(project, pinnedWorkspaceKeys),
    ),
  };
}

export function planPinnedSidebarReorder(input: {
  current: PinnedSidebarGroups;
  reordered: SidebarWorkspacePlacement[];
  localOrder: string[];
  movedKey?: string;
  now: string;
}): { localOrder: string[] | null; keysByHost: Map<string, Record<string, string>> } {
  const { current, reordered, localOrder, movedKey, now } = input;
  const keysByHost = new Map<string, Record<string, string>>();
  const { allPinnedChats, effectiveSortKeyByKey, syncedHostIds } = current;
  const visibleKeys = new Set(current.pinnedChats.map(({ workspaceKey }) => workspaceKey));
  const reorderedKeys = reordered
    .map(({ workspaceKey }) => workspaceKey)
    .filter((key) => visibleKeys.has(key));
  const movedSet = new Set(reorderedKeys);
  const allKeys = allPinnedChats.map(({ workspaceKey }) => workspaceKey);
  if (!hasVisibleOrderChanged({ currentOrder: allKeys, reorderedVisibleKeys: reorderedKeys })) {
    return { localOrder: null, keysByHost };
  }

  // A filtered drag fills only the slots the visible rows already occupied.
  let next = 0;
  const desiredKeys = allKeys.map((key) => (movedSet.has(key) ? reorderedKeys[next++]! : key));
  const synced = allPinnedChats.filter(({ serverId }) => syncedHostIds.has(serverId));
  const syncedByKey = new Map(synced.map((workspace) => [workspace.workspaceKey, workspace]));
  const changes = planPinSortKeys({
    current: synced.map(({ workspaceKey: id }) => ({ id, key: effectiveSortKeyByKey.get(id)! })),
    desiredIds: desiredKeys.filter((key) => syncedByKey.has(key)),
    hiddenIds: new Set(
      synced
        .filter(({ workspaceKey }) => !movedSet.has(workspaceKey))
        .map(({ workspaceKey }) => workspaceKey),
    ),
    movedId: movedKey,
    now,
  });
  const entriesByHost = new Map<string, [string, string][]>();
  for (const [key, sortKey] of changes) {
    if (sortKey === effectiveSortKeyByKey.get(key)) continue;
    const { serverId, workspaceId } = syncedByKey.get(key)!;
    const entries = entriesByHost.get(serverId) ?? [];
    entries.push([workspaceId, sortKey]);
    entriesByHost.set(serverId, entries);
  }
  for (const [serverId, entries] of entriesByHost)
    keysByHost.set(serverId, Object.fromEntries(entries));

  return {
    localOrder:
      synced.length < allKeys.length
        ? mergeWithRemainder({ currentOrder: localOrder, reorderedVisibleKeys: desiredKeys })
        : null,
    keysByHost,
  };
}
