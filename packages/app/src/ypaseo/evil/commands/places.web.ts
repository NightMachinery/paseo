// YPaseo fork: see YPASEO.md. The places the pickers list, read from the stores the sidebar, the
// tab bar and the command center read (not from the DOM), and gone to the way a click goes there:
// - workspaces: every one the hosts know that is not being archived, in the sidebar's order (the
//   order C-j and C-k step through), then the rest (in a collapsed section, say); with the project,
//   branch, host and the status the sidebar's dot shows;
// - tabs of the shown workspace, pane by pane in tab-bar order;
// - agents with a title, newest first, as the command center finds workspaces through them.
import { getStatusBucketLabel } from "@/hooks/sidebar-status-view-model";
import { i18n } from "@/i18n/i18next";
import { resolveAgentLabel } from "@/agent-presentation";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { useCreateFlowStore } from "@/stores/create-flow-store";
import { useKeyboardShortcutsStore } from "@/stores/keyboard-shortcuts-store";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { useSessionStore, type WorkspaceDescriptor } from "@/stores/session-store";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { buildDeterministicWorkspaceTabId } from "@/workspace-tabs/identity";
import type { WorkspaceTab } from "@/workspace-tabs/model";
import type { SidebarStateBucket } from "@/utils/sidebar-agent-state";
import { deriveShownWorkspaceStatus } from "@/workspace-status";
import { getEvilAppState } from "../engine/app-state";
import { focusedTabIn, isVisible, shownWorkspaceTabs } from "../engine/focus.web";
import { useEvilUiStore } from "../engine/store";
import { WORKSPACE_KEY, type PlaceEntry } from "./picker-order";
import { recentPlaces } from "./recent-places.web";

export const PLACE_TEXT = {
  current: "current",
  agentIn: "agent in",
} as const;

/** The names of tab kinds, for a tab's detail and for a tab with no title of its own. */
export const TAB_KIND_NAMES: Readonly<Record<string, string>> = {
  agent: "agent",
  provider_subagent: "subagent",
  terminal: "terminal",
  browser: "browser",
  file: "file",
  files: "files",
  changes_tree: "changes",
  pull_request: "pull request",
  draft: "draft",
  new_tab: "new tab",
  setup: "setup",
  commit_diff: "commit",
  working_diff: "diff",
  plugin: "plugin",
};

function workspaceKey(serverId: string, workspaceId: string): string {
  return `${serverId}:${workspaceId}`;
}

function currentWorkspaceKey(): string | null {
  const workspace = getEvilAppState().workspace;
  return workspace ? workspaceKey(workspace.serverId, workspace.workspaceId) : null;
}

function projectName(workspace: WorkspaceDescriptor): string | null {
  return workspace.projectCustomName ?? workspace.projectDisplayName ?? null;
}

function joinDetail(parts: readonly (string | null | undefined)[]): string | null {
  const text = parts.filter((part): part is string => Boolean(part)).join(" · ");
  return text || null;
}

interface KnownWorkspace {
  serverId: string;
  workspace: WorkspaceDescriptor;
  status: SidebarStateBucket;
}

/** Every workspace the hosts know, not being archived, keyed serverId:workspaceId. */
function knownWorkspaces(): Map<string, KnownWorkspace> {
  const sessions = useSessionStore.getState().sessions;
  const pendingCreateAttempts = useCreateFlowStore.getState().pendingByDraftId;
  const known = new Map<string, KnownWorkspace>();
  for (const [serverId, session] of Object.entries(sessions)) {
    if (!session) {
      continue;
    }
    for (const workspace of session.workspaces.values()) {
      if (workspace.archivingAt) {
        continue;
      }
      const status = deriveShownWorkspaceStatus({
        serverId,
        workspace,
        pendingCreateAttempts,
        hostDisconnected: session.hostDisconnected,
        workspaceAgentActivity: session.workspaceAgentActivity,
      }).status;
      known.set(workspaceKey(serverId, workspace.id), { serverId, workspace, status });
    }
  }
  return known;
}

/** Workspace keys in the sidebar's order, then the ones it does not show in a row. */
function sidebarOrder(known: ReadonlyMap<string, KnownWorkspace>): string[] {
  const targets = useKeyboardShortcutsStore.getState().sidebarShortcutWorkspaceTargets;
  const shown = targets
    .map((target) => workspaceKey(target.serverId, target.workspaceId))
    .filter((key) => known.has(key));
  const listed = new Set(shown);
  return [...shown, ...[...known.keys()].filter((key) => !listed.has(key))];
}

function hostLabels(): Map<string, string> | null {
  const hosts = getHostRuntimeStore().getHosts();
  return hosts.length > 1 ? new Map(hosts.map((host) => [host.serverId, host.label])) : null;
}

/** Every workspace, in the sidebar's order. Its detail says which is the current one, unless the
 * caller marks that itself. */
export function workspacePlaces({ sayCurrent = true } = {}): PlaceEntry[] {
  const known = knownWorkspaces();
  const hosts = hostLabels();
  const current = currentWorkspaceKey();
  return sidebarOrder(known).flatMap((key, order) => {
    const entry = known.get(key);
    if (!entry) {
      return [];
    }
    const { serverId, workspace, status } = entry;
    const branch = workspace.gitRuntime?.currentBranch ?? null;
    return [
      {
        kind: "place",
        place: "workspace",
        key: `${WORKSPACE_KEY}${key}`,
        id: key,
        label: workspace.title ?? workspace.name,
        aliases: [workspace.name, projectName(workspace), branch].filter((alias): alias is string =>
          Boolean(alias),
        ),
        order,
        current: key === current,
        detail: joinDetail([
          sayCurrent && key === current ? PLACE_TEXT.current : null,
          projectName(workspace),
          branch,
          hosts?.get(serverId),
        ]),
        status:
          status === "done"
            ? null
            : { bucket: status, label: getStatusBucketLabel(status, i18n.t) },
        run: () => {
          navigateToWorkspace({ serverId, workspaceId: workspace.id });
        },
      },
    ];
  });
}

/** The workspaces visited, most recent first, as workspace picker keys. */
export function visitedWorkspaces(): string[] {
  return [
    ...new Set(
      recentPlaces().map(
        (place) => `${WORKSPACE_KEY}${workspaceKey(place.serverId, place.workspaceId)}`,
      ),
    ),
  ];
}

/** The shown workspace's tabs visited, most recent first, as tab picker keys. */
export function visitedTabs(): string[] {
  const shown = getEvilAppState().workspace;
  if (!shown) {
    return [];
  }
  return recentPlaces().flatMap((place) =>
    place.serverId === shown.serverId && place.workspaceId === shown.workspaceId && place.tabId
      ? [`tab:${place.tabId}`]
      : [],
  );
}

/** The test id of a tab's chip in the tab bar. */
export function tabChipTestId(tab: WorkspaceTab): string {
  const identity =
    tab.target.kind === "new_tab" ? tab.tabId : buildDeterministicWorkspaceTabId(tab.target);
  return `workspace-tab-${identity}`;
}

function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? path;
}

/**
 * A tab's title: the agent's title or the file's name from the stores; for the kinds whose title
 * only their panel computes (terminals, browser pages, plugins), the label its chip shows; else
 * the kind.
 */
function tabTitle(tab: WorkspaceTab, serverId: string): string {
  const target = tab.target;
  if (target.kind === "agent") {
    const agent = useSessionStore.getState().sessions[serverId]?.agents.get(target.agentId);
    const title = resolveAgentLabel(agent?.title);
    if (title) {
      return title;
    }
  }
  if (target.kind === "file") {
    return basename(target.path);
  }
  const chips = document.querySelectorAll<HTMLElement>(`[data-testid="${tabChipTestId(tab)}"]`);
  const chip = [...chips].find(isVisible);
  const named = chip?.getAttribute("aria-label")?.trim() || chip?.textContent?.trim();
  return named || (TAB_KIND_NAMES[target.kind] ?? target.kind);
}

/** The tabs of the shown workspace, pane by pane in tab-bar order, numbered from `from`. */
export function tabPlaces(from = 0): PlaceEntry[] {
  const shown = shownWorkspaceTabs();
  const serverId = getEvilAppState().workspace?.serverId ?? "";
  if (!shown) {
    return [];
  }
  const region = useEvilUiStore.getState().region;
  const current = focusedTabIn(region === "sidebar" ? "main" : region)?.tab.tabId ?? null;
  return shown.tabs.map((tab, order) => {
    const kind = TAB_KIND_NAMES[tab.target.kind] ?? tab.target.kind;
    const title = tabTitle(tab, serverId);
    const isCurrent = tab.tabId === current;
    return {
      kind: "place",
      place: "tab",
      key: `tab:${tab.tabId}`,
      id: tab.tabId,
      label: title,
      aliases: [kind],
      order: from + order,
      current: isCurrent,
      // A tab named by its kind (the explorer's files and changes) needs no detail saying so.
      detail: joinDetail([isCurrent ? PLACE_TEXT.current : null, title === kind ? null : kind]),
      status: null,
      run: () => {
        useWorkspaceLayoutStore.getState().focusTab(shown.key, tab.tabId);
      },
    };
  });
}

/** The agents the shown workspace has a tab for, keyed serverId:agentId. */
function agentsWithTabs(): Set<string> {
  const serverId = getEvilAppState().workspace?.serverId ?? "";
  const tabs = shownWorkspaceTabs()?.tabs ?? [];
  return new Set(
    tabs.flatMap((tab) =>
      tab.target.kind === "agent" ? [`${serverId}:${tab.target.agentId}`] : [],
    ),
  );
}

/** Agents with a title in workspaces that are not being archived, newest first; not the ones the
 * shown workspace has a tab for, which the finder lists as tabs. */
export function agentPlaces(from: number): PlaceEntry[] {
  const known = knownWorkspaces();
  const tabbed = agentsWithTabs();
  const sessions = useSessionStore.getState().sessions;
  const agents = Object.entries(sessions).flatMap(([serverId, session]) =>
    session ? [...session.agents.values()].map((agent) => ({ serverId, agent })) : [],
  );
  agents.sort((a, b) => b.agent.lastActivityAt.getTime() - a.agent.lastActivityAt.getTime());
  return agents.flatMap(({ serverId, agent }, index) => {
    const title = resolveAgentLabel(agent.title);
    const workspaceId = agent.workspaceId;
    const workspace = workspaceId ? known.get(workspaceKey(serverId, workspaceId)) : null;
    if (!title || !workspace || agent.archivedAt || agent.background) {
      return [];
    }
    if (tabbed.has(`${serverId}:${agent.id}`)) {
      return [];
    }
    const workspaceTitle = workspace.workspace.title ?? workspace.workspace.name;
    return [
      {
        kind: "place",
        place: "agent",
        key: `agent:${serverId}:${agent.id}`,
        id: agent.id,
        label: title,
        aliases: [workspaceTitle],
        order: from + index,
        current: false,
        detail: `${PLACE_TEXT.agentIn} ${workspaceTitle}`,
        status: null,
        run: () => {
          navigateToAgent({ serverId, agentId: agent.id });
        },
      },
    ];
  });
}
