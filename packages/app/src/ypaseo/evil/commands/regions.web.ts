// YPaseo fork: see YPASEO.md. Moving Normal-mode keys between the sidebar, the focused split pane
// and the explorer, and stepping through split panes.
import { isWorkspaceShown } from "../engine/app-state";
import { focusRegionPane, mainPaneIds, sidebarElement } from "../engine/focus.web";
import { useEvilUiStore } from "../engine/store";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { ensureListCursor } from "./list-adapters.web";
import type { EvilCommandDefinition } from "./registry";

function blurUnlessInside(region: HTMLElement | null): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && !region?.contains(active)) {
    active.blur();
  }
}

function toSidebar(): boolean {
  const sidebar = sidebarElement();
  if (!sidebar) {
    return false;
  }
  blurUnlessInside(sidebar);
  useEvilUiStore.setState({ region: "sidebar" });
  ensureListCursor();
  return true;
}

function toPane(region: "main" | "explorer"): boolean {
  if (!focusRegionPane(region)) {
    return false;
  }
  blurUnlessInside(null);
  useEvilUiStore.setState({ region });
  ensureListCursor();
  return true;
}

function nextPane(count: number): boolean {
  const panes = mainPaneIds();
  if (!panes || panes.ids.length === 0) {
    return false;
  }
  const at = panes.focused ? panes.ids.indexOf(panes.focused) : -1;
  const next = panes.ids[(at + count + panes.ids.length) % panes.ids.length];
  useWorkspaceLayoutStore.getState().focusPane(panes.key, next);
  blurUnlessInside(null);
  useEvilUiStore.setState({ region: "main" });
  return true;
}

export const REGION_COMMANDS: readonly EvilCommandDefinition[] = [
  { id: "region-sidebar", label: "Keys to the sidebar", need: "the sidebar open", run: toSidebar },
  {
    id: "region-main",
    label: "Keys to the focused pane",
    when: isWorkspaceShown,
    need: "an open workspace",
    run: () => toPane("main"),
  },
  {
    id: "region-explorer",
    label: "Keys to the explorer",
    when: isWorkspaceShown,
    need: "the explorer open",
    run: () => toPane("explorer"),
  },
  {
    id: "pane-next",
    label: "Next split pane",
    when: isWorkspaceShown,
    need: "an open workspace",
    repeatable: true,
    run: nextPane,
  },
];
