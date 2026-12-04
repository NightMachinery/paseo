// YPaseo fork: see YPASEO.md. The bridge from evil to Paseo's own shortcut system ("stock"):
// running a stock binding action through the stock router, dispatching a stock dispatcher action,
// and running a command-center contribution. The typed exhaustive maps below name the evil command
// for every stock action, or say why there is none, so an upstream merge that adds an action
// fails the typecheck here until someone decides what evil does with it.

import type { CommandCenterTab } from "@/command-center/tabs";
import type {
  KeyboardActionId as BindingActionId,
  KeyboardShortcutPayload,
  MessageInputKeyboardActionKind,
} from "@/keyboard/actions";
import type {
  KeyboardActionDefinition,
  KeyboardActionId as DispatcherActionId,
} from "@/keyboard/keyboard-action-dispatcher";
import { useKeyboardShortcutsStore } from "@/stores/keyboard-shortcuts-store";
import { getEvilAppState } from "../engine/app-state";
import { getYpaseoShortcutRunner } from "./stock-runner";

export type StockMapping = { command: string } | { command: null; reason: string };

function to(command: string): StockMapping {
  return { command };
}

function none(reason: string): StockMapping {
  return { command: null, reason };
}

const LAUNCHER_ONLY = none(
  "the new-tab launcher's own key; evil opens the same panels with agent-new, browser-new, " +
    "changes-open and explorer-files",
);

/** Every stock binding action (keyboard/actions.ts) and the evil command that runs it. */
export const BINDING_ACTION_COMMANDS: Record<BindingActionId, StockMapping> = {
  "ypaseo.transcript.open": to("transcript-open"),
  "agent.interrupt": to("agent-stop"),
  "agent.new": to("project-open"),
  "workspace.tab.menu.open": to("tab-new"),
  "workspace.tab.target.agent": LAUNCHER_ONLY,
  "workspace.tab.target.browser": LAUNCHER_ONLY,
  "workspace.tab.target.changes": LAUNCHER_ONLY,
  "workspace.tab.target.files": LAUNCHER_ONLY,
  "workspace.tab.close.current": to("tab-close"),
  "workspace.tab.navigate.index": none(
    "tabs by number stay on Cmd+Alt+digit; evil steps through tabs with g t and g T",
  ),
  "workspace.tab.navigate.relative": to("tab-next"),
  "workspace.pane.split.right": to("pane-split-right"),
  "workspace.pane.split.down": to("pane-split-down"),
  "workspace.pane.focus.left": to("pane-left"),
  "workspace.pane.focus.right": to("pane-right"),
  "workspace.pane.focus.up": to("pane-up"),
  "workspace.pane.focus.down": to("pane-down"),
  "workspace.pane.move-tab.left": to("tab-move-left"),
  "workspace.pane.move-tab.right": to("tab-move-right"),
  "workspace.pane.move-tab.up": to("tab-move-up"),
  "workspace.pane.move-tab.down": to("tab-move-down"),
  "workspace.pane.close": to("pane-close"),
  "workspace.navigate.index": to("workspace-1"),
  "workspace.navigate.relative": to("workspace-next"),
  "sidebar.toggle.left": to("sidebar-toggle"),
  "sidebar.toggle.right": to("explorer-toggle"),
  "sidebar.toggle.both": to("sidebars-toggle"),
  "settings.toggle": to("settings"),
  "command-center.toggle": to("find"),
  "command-center.files": to("files-search"),
  "shortcuts.dialog.toggle": to("stock-shortcuts"),
  "workspace.terminal.new": to("terminal-new"),
  "workspace.new": to("workspace-new"),
  "workspace.project.pick": none(
    "exists only on the New workspace screen, where files-search (SPC f f) reaches it",
  ),
  "worktree.new": to("worktree-new"),
  "workspace.archive": to("workspace-archive"),
  "workspace.archive.undo": to("workspace-archive-undo"),
  "workspace.pin": to("workspace-pin"),
  "view.toggle.focus": to("focus-mode-toggle"),
  "theme.cycle": to("theme-cycle"),
  "message-input.action": none("one command per kind; see MESSAGE_INPUT_KIND_COMMANDS"),
};

/** The kinds of the stock `message-input.action` binding action. */
export const MESSAGE_INPUT_KIND_COMMANDS: Record<MessageInputKeyboardActionKind, StockMapping> = {
  focus: to("insert"),
  send: to("send"),
  "dictation-toggle": to("dictation-toggle"),
  "dictation-cancel": none("Escape's job inside the composer while dictating"),
  "dictation-confirm": none("Enter's job inside the composer while dictating"),
  "voice-toggle": to("voice-toggle"),
  "voice-mute-toggle": to("voice-mute-toggle"),
  "mode-cycle": to("mode-cycle"),
  "model-toggle": to("model-picker"),
  "effort-cycle": to("effort-cycle"),
};

/** Every stock dispatcher action (keyboard/keyboard-action-dispatcher.ts). */
export const DISPATCHER_ACTION_COMMANDS: Record<DispatcherActionId, StockMapping> = {
  "ypaseo.transcript.open": to("transcript-open"),
  "agent.interrupt": to("agent-stop"),
  "message-input.focus": to("insert"),
  "message-input.send": to("send"),
  "message-input.dictation-toggle": to("dictation-toggle"),
  "message-input.dictation-cancel": MESSAGE_INPUT_KIND_COMMANDS["dictation-cancel"],
  "message-input.dictation-confirm": MESSAGE_INPUT_KIND_COMMANDS["dictation-confirm"],
  "message-input.voice-toggle": to("voice-toggle"),
  "message-input.voice-mute-toggle": to("voice-mute-toggle"),
  "message-input.mode-cycle": to("mode-cycle"),
  "message-input.model-toggle": to("model-picker"),
  "message-input.effort-cycle": to("effort-cycle"),
  "workspace.agent.new": to("agent-new"),
  "workspace.tab.menu.open": to("tab-new"),
  "workspace.tab.target.agent": LAUNCHER_ONLY,
  "workspace.tab.target.browser": LAUNCHER_ONLY,
  "workspace.tab.target.changes": LAUNCHER_ONLY,
  "workspace.tab.target.files": LAUNCHER_ONLY,
  "workspace.tab.close-current": to("tab-close"),
  "workspace.tab.navigate-index": BINDING_ACTION_COMMANDS["workspace.tab.navigate.index"],
  "workspace.tab.navigate-relative": to("tab-next"),
  "workspace.tab.open": to("changes-open"),
  "workspace.tab.rename-current": to("tab-rename"),
  "workspace.tab.reload-current": to("tab-reload"),
  "workspace.tab.copy-resume-command": to("yank-resume"),
  "workspace.tab.copy-id": to("yank-id"),
  "workspace.tab.copy-file-path": none("M2: yank-path copies the workspace path in M1"),
  "workspace.tab.reveal-in-files": to("tab-reveal-in-files"),
  "workspace.tab.close-left": to("tab-close-left"),
  "workspace.tab.close-right": to("tab-close-right"),
  "workspace.tab.close-others": to("tab-close-others"),
  "workspace.pane.split.right": to("pane-split-right"),
  "workspace.pane.split.down": to("pane-split-down"),
  "workspace.pane.focus.left": to("pane-left"),
  "workspace.pane.focus.right": to("pane-right"),
  "workspace.pane.focus.up": to("pane-up"),
  "workspace.pane.focus.down": to("pane-down"),
  "workspace.pane.move-tab.left": to("tab-move-left"),
  "workspace.pane.move-tab.right": to("tab-move-right"),
  "workspace.pane.move-tab.up": to("tab-move-up"),
  "workspace.pane.move-tab.down": to("tab-move-down"),
  "workspace.pane.close": to("pane-close"),
  "workspace.focus.toggle": to("focus-mode-toggle"),
  "workspace.terminal.new": to("terminal-new"),
  "workspace.browser.new": to("browser-new"),
  "sidebar.toggle.right": to("explorer-toggle"),
  "sidebar.toggle.both": to("sidebars-toggle"),
  "workspace.new": to("workspace-new"),
  "workspace.project.pick": BINDING_ACTION_COMMANDS["workspace.project.pick"],
  "worktree.new": to("worktree-new"),
  "workspace.archive": to("workspace-archive"),
  "workspace.archive.undo": to("workspace-archive-undo"),
  "workspace.pin": to("workspace-pin"),
  "workspace.rename": to("workspace-rename"),
  "workspace.setup.show": to("workspace-setup"),
};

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
  | "workspace:workspace:archive"
  | "workspace:workspace:pin"
  | "workspace:workspace:rename"
  | "workspace:workspace:copy-path"
  | "workspace:workspace:copy-branch-name"
  | "workspace:workspace:show-setup"
  | "workspace:workspace:toggle-explorer-sidebar"
  | "workspace:workspace:toggle-focus-mode"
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
  "workspace:workspace:archive": to("workspace-archive"),
  "workspace:workspace:pin": to("workspace-pin"),
  "workspace:workspace:rename": to("workspace-rename"),
  "workspace:workspace:copy-path": to("yank-path"),
  "workspace:workspace:copy-branch-name": to("yank-branch"),
  "workspace:workspace:show-setup": to("workspace-setup"),
  "workspace:workspace:toggle-explorer-sidebar": to("explorer-toggle"),
  "workspace:workspace:toggle-focus-mode": to("focus-mode-toggle"),
  "ypaseo-open-transcript:ypaseo-open-transcript": to("transcript-open"),
};

/** Runs a stock binding action through the stock router, as its own key would. */
export function runBindingAction(action: BindingActionId, payload: KeyboardShortcutPayload) {
  const runner = getYpaseoShortcutRunner();
  if (!runner) {
    return false;
  }
  return runner({ action, payload, captureFocusRestore: getEvilAppState().captureFocusRestore });
}

/** Dispatches a stock dispatcher action; false when no live handler took it. */
export function dispatchAction(action: KeyboardActionDefinition): boolean {
  const dispatcher = getEvilAppState().dispatcher;
  return dispatcher ? dispatcher.dispatch(action) : false;
}

/** Runs a live command-center contribution by its published id; false when it is absent. */
export function runContribution(id: StaticContributionId): boolean {
  const contribution = getEvilAppState().contributions.find((c) => c.id === id);
  if (!contribution) {
    return false;
  }
  void contribution.run();
  return true;
}

/** Opens the stock command center on one of its tabs. */
export function openCommandCenter(tab: CommandCenterTab): boolean {
  getEvilAppState().captureFocusRestore();
  useKeyboardShortcutsStore.getState().setCommandCenterOpen(true, tab);
  return true;
}
