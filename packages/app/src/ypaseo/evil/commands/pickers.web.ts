// YPaseo fork: see YPASEO.md. The pickers, all on the M-x palette (engine/palette.web.ts), so they
// share its matcher, ranking, keys and look, and each keeps its own history:
// - find (SPC SPC): every workspace, the shown workspace's tabs, titled agents, then every command
//   M-x lists, each row tagged with its kind; its workspaces stand in workspace-switch's order;
// - workspace-switch (SPC RET): the workspaces, most recently visited first, then in the
//   sidebar's order;
// - tab-switch (SPC , and SPC b b): the shown workspace's tabs, most recently visited first.
// A place picked runs what a click on it runs and keeps the mode the picker was opened from.
// Paseo's own command center stays one command away (stock-command-center).
import { isWorkspaceShown } from "../engine/app-state";
import { openPalette } from "../engine/palette.web";
import {
  agentPlaces,
  tabPlaces,
  visitedTabs,
  visitedWorkspaces,
  workspacePlaces,
} from "./places.web";
import type { EvilCommandDefinition } from "./registry";
import { runBindingAction } from "./stock";

/** SPC SPC: go anywhere, or run anything M-x runs. */
function openFinder(): boolean {
  const workspaces = workspacePlaces();
  const tabs = tabPlaces(workspaces.length);
  const agents = agentPlaces(workspaces.length + tabs.length);
  openPalette({
    purpose: "find",
    count: null,
    places: [...workspaces, ...tabs, ...agents],
    visited: visitedWorkspaces(),
  });
  return true;
}

function openWorkspacePicker(): boolean {
  openPalette({
    purpose: "workspace",
    count: null,
    places: workspacePlaces(),
    visited: visitedWorkspaces(),
  });
  return true;
}

function openTabPicker(): boolean {
  const places = tabPlaces();
  if (places.length === 0) {
    return false;
  }
  openPalette({ purpose: "tab", count: null, places, visited: visitedTabs() });
  return true;
}

export const PICKER_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "find",
    label: "Find a place or command",
    aliases: ["go to", "workspace", "tab", "agent", "search"],
    run: openFinder,
  },
  {
    id: "workspace-switch",
    label: "Switch workspace",
    aliases: ["jump", "project"],
    run: openWorkspacePicker,
  },
  {
    id: "tab-switch",
    label: "Switch to a tab by name",
    aliases: ["buffer", "tabs"],
    when: isWorkspaceShown,
    need: "an open workspace",
    run: openTabPicker,
  },
  {
    id: "stock-command-center",
    label: "Paseo's command center",
    aliases: ["command palette", "cmd k"],
    run: () => runBindingAction("command-center.toggle", null),
  },
];
