// YPaseo fork: see YPASEO.md. The bridge from evil to Paseo's own actions ("stock"): dispatching
// an action through Paseo's registry and running a command-center contribution. The maps name the
// evil command for every command-center entry, or say why there is none; core-action-commands.ts
// has the same for the registered actions. engine/coverage.test.ts fails when an upstream merge
// adds one of either.

import type { CommandCenterTab } from "@/command-center/tabs";
import type { GitActionId } from "@/git/policy";
import { useKeyboardShortcutsStore } from "@/stores/keyboard-shortcuts-store";
import { getEvilAppState } from "../engine/app-state";
import { GIT_MENU_ITEM, none, to, type StockMapping } from "./core-action-commands";

/** The command center's static contributions, by published id (source id, then own id). */
export type StaticContributionId =
  | "root:add-project"
  | "root:new-workspace"
  | "root:import-session"
  | "root:home"
  | "root:history"
  | "root:schedules"
  | "root:settings"
  | "root:toggle-left-sidebar"
  | "root:copy-browser-host-name"
  | "root:keyboard-shortcuts"
  | "root:sidebar-grouping"
  | "root:switch-recent-workspace"
  | "root:plugins"
  | "root:change-theme"
  | "workspace:workspace:archive"
  | "workspace:workspace:pin"
  | "workspace:workspace:rename"
  | "workspace:workspace:copy-path"
  | "workspace:workspace:compaction"
  | "workspace:workspace:copy-branch-name"
  | "workspace:workspace:show-setup"
  | "workspace:workspace:toggle-explorer-sidebar"
  | "workspace:workspace:toggle-focus-mode"
  | "model-upgrade:update-agent-models"
  | "recent-dictations:recent-dictations"
  | "mic-hold:hold"
  | "mic-hold:release"
  | "mic-hold:after-recording"
  | "ypaseo-open-transcript:ypaseo-open-transcript";

export const STATIC_CONTRIBUTION_COMMANDS: Record<StaticContributionId, StockMapping> = {
  "root:add-project": to("project-open"),
  "root:new-workspace": to("workspace-new"),
  "root:import-session": to("session-import"),
  "root:home": to("home"),
  "root:history": to("sessions"),
  "root:schedules": to("schedules"),
  "root:settings": to("settings"),
  "root:toggle-left-sidebar": to("sidebar-toggle"),
  "root:copy-browser-host-name": to("yank-browser-host"),
  "root:keyboard-shortcuts": to("stock-shortcuts"),
  "root:sidebar-grouping": to("sidebar-grouping"),
  "root:switch-recent-workspace": none(
    "upstream opens its recent workspace picker through the command center",
  ),
  "root:plugins": none("opens the command center's plugin list"),
  "root:change-theme": to("theme-cycle"),
  "workspace:workspace:archive": to("workspace-archive"),
  "workspace:workspace:pin": to("workspace-pin"),
  "workspace:workspace:rename": to("workspace-rename"),
  "workspace:workspace:copy-path": to("yank-path"),
  "workspace:workspace:compaction": to("workspace-compaction"),
  "workspace:workspace:copy-branch-name": to("yank-branch"),
  "workspace:workspace:show-setup": to("workspace-setup"),
  "workspace:workspace:toggle-explorer-sidebar": to("explorer-toggle"),
  "workspace:workspace:toggle-focus-mode": to("focus-mode-toggle"),
  "model-upgrade:update-agent-models": to("update-agent-models"),
  "recent-dictations:recent-dictations": to("recent-dictations"),
  "mic-hold:hold": to("microphone-hold"),
  "mic-hold:release": to("microphone-release"),
  "mic-hold:after-recording": to("microphone-hold-after-recording-toggle"),
  "ypaseo-open-transcript:ypaseo-open-transcript": to("transcript-open"),
};

/** The workspace's git actions (git/policy.ts); each is the entry workspace:git:<id>. */
export const GIT_ACTION_COMMANDS: Record<GitActionId, StockMapping> = {
  commit: to("git-commit"),
  push: to("git-push"),
  pull: to("git-pull"),
  fetch: GIT_MENU_ITEM,
  "pull-rebase": GIT_MENU_ITEM,
  "force-push": GIT_MENU_ITEM,
  sync: GIT_MENU_ITEM,
  "commit-and-push": GIT_MENU_ITEM,
  "commit-push-and-create-pr": GIT_MENU_ITEM,
  "create-pr": GIT_MENU_ITEM,
  "view-pr": GIT_MENU_ITEM,
  "merge-pr-squash": GIT_MENU_ITEM,
  "merge-pr-merge": GIT_MENU_ITEM,
  "merge-pr-rebase": GIT_MENU_ITEM,
  "enable-pr-auto-merge-squash": GIT_MENU_ITEM,
  "enable-pr-auto-merge-merge": GIT_MENU_ITEM,
  "enable-pr-auto-merge-rebase": GIT_MENU_ITEM,
  "disable-pr-auto-merge": GIT_MENU_ITEM,
  "merge-branch": GIT_MENU_ITEM,
  "merge-from-base": GIT_MENU_ITEM,
};

/** The choice groups of an agent's or draft's controls (command-center/agent-control-contributions.ts). */
export const AGENT_CONTROL_GROUP_COMMANDS: Record<string, StockMapping> = {
  models: to("model-picker"),
  "switch-model": to("model-picker"),
  "apply-profile": none("opens the agent profiles list in the command center"),
  thinking: to("effort-cycle"),
  modes: to("mode-cycle"),
  profiles: none(
    "a host's saved provider profiles, picked in the composer's menu; M-x lists each by name",
  ),
  "plan-mode": none("only for providers with a plan mode; M-x lists its on and off choices"),
  "fast-mode": none("only for providers with a fast mode; M-x lists its on and off choices"),
};

/**
 * Command-center sources whose entries are made at run time, by source id prefix
 * ("rewind:<server>:<agent>"), and the workspace's per-label choices.
 */
export const DYNAMIC_CONTRIBUTION_COMMANDS: Record<string, StockMapping> = {
  agent: none("an agent's controls; AGENT_CONTROL_GROUP_COMMANDS maps each group"),
  draft: none("a draft's controls; AGENT_CONTROL_GROUP_COMMANDS maps each group"),
  rewind: none("the chat's rewind choices after a turn; M-x lists them by name"),
  plugins: none("installed plugins' own commands; M-x lists them by name"),
  "ypaseo-evil": none("evil's own command-center entries, which run evil commands"),
  "workspace:label": none(
    "one choice per label the user named; the command center (SPC SPC) picks them",
  ),
};

/**
 * Runs one of Paseo's registered actions, as its own key would; false when nothing took it. An
 * action that opens the command center leaves it knowing what to focus again when it closes.
 */
export function runCoreAction(actionId: string, input?: { index: number }): boolean {
  const { registry, captureFocusRestore } = getEvilAppState();
  if (!registry) {
    return false;
  }
  const wasOpen = useKeyboardShortcutsStore.getState().commandCenterOpen;
  const handled = registry.dispatch(actionId, input);
  if (handled && !wasOpen && useKeyboardShortcutsStore.getState().commandCenterOpen) {
    captureFocusRestore();
  }
  return handled;
}

/** Runs a live command-center contribution by its published id; false when it is absent. */
export function runContribution(id: StaticContributionId): boolean {
  const contribution = getEvilAppState().contributions.find((c) => c.id === id);
  if (!contribution?.run || contribution.disabled) {
    return false;
  }
  void contribution.run();
  return true;
}

/** Opens the stock command center on one of its tabs. */
export function openCommandCenter(tab: CommandCenterTab): boolean {
  getEvilAppState().captureFocusRestore();
  useKeyboardShortcutsStore.getState().setCommandCenterOpen(true, { tab });
  return true;
}
