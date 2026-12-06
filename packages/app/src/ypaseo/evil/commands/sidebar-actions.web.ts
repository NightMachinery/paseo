// YPaseo fork: see YPASEO.md. The left sidebar's own buttons as evil commands, now that hints
// skip the sidebar unless it is the focused region (commands/hints.web.ts): the hosts and help
// menus of its footer, the workspace list's display preferences, and the plugins' items. The
// header rows already have commands (New workspace, History, Search, Schedules), as do Add
// project, Usage and Settings. Also: keeping the active workspace's row in view after C-j and C-k.
import { getEvilAppState } from "../engine/app-state";
import { sidebarElement } from "../engine/focus.web";
import { pressMenuItem, pressTestId, visibleTestId } from "./dom-actions.web";
import { startHintsIn } from "./hints.web";
import type { EvilCommandDefinition } from "./registry";

const SIDEBAR = { need: "the sidebar open (SPC t b)" };

/** Presses a footer button, through the footer's overflow menu when the sidebar is too narrow
 * to show it. */
function pressFooterButton(testId: string): boolean {
  const sidebar = sidebarElement();
  if (!sidebar) {
    return false;
  }
  if (pressTestId([testId], sidebar)) {
    return true;
  }
  const overflow = visibleTestId(["sidebar-footer-overflow"], sidebar);
  return overflow ? pressMenuItem({ trigger: overflow, open: "click", items: [testId] }) : false;
}

const PLUGIN_ITEM = '[data-testid^="plugin-sidebar-"]:not([data-testid$="-popover"])';

/** Hints over the plugins' sidebar items (a lone target is pressed at once). */
function pluginItems(): boolean {
  const sidebar = sidebarElement();
  if (!sidebar || !sidebar.querySelector(PLUGIN_ITEM)) {
    return false;
  }
  return startHintsIn(
    {
      root: sidebar,
      overlay: null,
      preferred: sidebar,
      skip: (element) => element.closest(PLUGIN_ITEM) === null,
      name: "sidebar plugins",
    },
    "click",
    true,
  );
}

/** Frames to wait for the sidebar to show the newly active workspace's row. */
const REVEAL_FRAMES = 20;

/**
 * Scrolls the sidebar so the shown workspace's row is in view, once the route has moved to it
 * (C-j and C-k; the sidebar keeps its scroll otherwise).
 */
export function revealActiveSidebarRow(frames = REVEAL_FRAMES): void {
  requestAnimationFrame(() => {
    const workspace = getEvilAppState().workspace;
    const id = workspace
      ? `sidebar-workspace-row-${workspace.serverId}:${workspace.workspaceId}`
      : "";
    const row = id ? visibleTestId([id], sidebarElement()) : null;
    if (row) {
      row.scrollIntoView({ block: "nearest" });
    } else if (frames > 0) {
      revealActiveSidebarRow(frames - 1);
    }
  });
}

export const SIDEBAR_ACTION_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "hosts-menu",
    label: "The hosts menu",
    aliases: ["daemons", "servers", "connections", "add host"],
    ...SIDEBAR,
    run: () => pressFooterButton("sidebar-hosts-trigger"),
  },
  {
    id: "help-menu",
    label: "Paseo's help menu",
    aliases: ["changelog", "diagnostics", "version", "discord", "github"],
    ...SIDEBAR,
    run: () => pressFooterButton("sidebar-help"),
  },
  {
    id: "sidebar-display",
    label: "The sidebar's display preferences",
    aliases: ["grouping", "sort", "workspace titles", "checks"],
    ...SIDEBAR,
    run: () => pressTestId(["sidebar-display-preferences-menu"], sidebarElement()),
  },
  {
    id: "sidebar-plugins",
    label: "A plugin's item in the sidebar",
    aliases: ["plugin", "agent desk", "extensions"],
    need: "a plugin item in the sidebar",
    run: pluginItems,
  },
];
