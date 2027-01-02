// YPaseo fork: see YPASEO.md. What evil, the modal key layer, does for each action Paseo itself
// registers (core-actions/internal/actions.ts): the evil command that runs it, or why there is
// none. The key labels read this map (shortcut-labels.web.ts), and engine/coverage.test.ts fails
// when an upstream merge adds an action that is missing here, until someone decides what evil does
// with it. Kept free of runtime imports: the keybinding registry loads it with the labels.

export type StockMapping = { command: string } | { command: null; reason: string };

export function to(command: string): StockMapping {
  return { command };
}

export function none(reason: string): StockMapping {
  return { command: null, reason };
}

export const GIT_MENU_ITEM = none(
  "an item of the git menu (SPC g m), offered only when it applies; M-x also lists it by name",
);

const HELD_SWITCHER = none(
  "upstream's switcher, held open with its own key; evil has recent places (Cmd+N, Cmd+M)",
);

const PULL_REQUEST_PLACE = none(
  "the pull request in a given pane; evil's pull-request-open takes Paseo's own choice of pane",
);

export const CORE_ACTION_COMMANDS: Readonly<Record<string, StockMapping>> = {
  "ypaseo.transcript.open": to("transcript-open"),
  // App shell
  "paseo.project.open": to("project-open"),
  "paseo.workspace.new": to("workspace-new"),
  "paseo.command-center.toggle": to("stock-command-center"),
  "paseo.command-center.files": to("files-search"),
  "paseo.command-center.archived": to("archived-find"),
  "paseo.shortcuts-dialog.toggle": to("stock-shortcuts"),
  "paseo.settings.toggle": to("settings"),
  "paseo.theme.cycle": to("theme-cycle"),
  "paseo.sidebar.toggle.left": to("sidebar-toggle"),
  "paseo.sidebar.toggle.right": to("explorer-toggle"),
  "paseo.sidebar.toggle.both": to("sidebars-toggle"),
  "paseo.workspace.navigate.index": to("workspace-1"),
  "paseo.workspace.previous": to("workspace-prev"),
  "paseo.workspace.next": to("workspace-next"),
  "paseo.workspace.switcher.next": HELD_SWITCHER,
  "paseo.workspace.switcher.previous": HELD_SWITCHER,
  "paseo.workspace.project.pick": none(
    "exists only on the New workspace screen, where files-search (SPC f f) reaches it",
  ),
  // Workspace
  "paseo.workspace.archive": to("workspace-archive"),
  "paseo.workspace.archive.undo": to("workspace-archive-undo"),
  "paseo.workspace.pin": to("workspace-pin"),
  "paseo.workspace.rename": to("workspace-rename"),
  "paseo.workspace.setup.show": to("workspace-setup"),
  "paseo.workspace.focus.toggle": to("focus-mode-toggle"),
  // Git
  "paseo.git.fetch": GIT_MENU_ITEM,
  "paseo.git.pull": to("git-pull"),
  "paseo.git.pull.rebase": GIT_MENU_ITEM,
  "paseo.git.push": to("git-push"),
  "paseo.git.push.force": GIT_MENU_ITEM,
  "paseo.git.sync": GIT_MENU_ITEM,
  "paseo.git.commit": to("git-commit"),
  "paseo.git.commit.push": GIT_MENU_ITEM,
  "paseo.git.commit.pr": GIT_MENU_ITEM,
  "paseo.git.pr.create": GIT_MENU_ITEM,
  "paseo.git.pr.view": GIT_MENU_ITEM,
  "paseo.git.pr.merge": GIT_MENU_ITEM,
  "paseo.git.branch.merge": GIT_MENU_ITEM,
  "paseo.git.branch.update": GIT_MENU_ITEM,
  // Tabs
  "paseo.workspace.tab.menu.open": to("tab-new"),
  "paseo.workspace.tab.target.agent": to("agent-new"),
  "paseo.workspace.tab.target.browser": to("browser-new"),
  "paseo.workspace.tab.target.changes": to("changes-open"),
  "paseo.workspace.tab.target.files": to("explorer-files"),
  "paseo.workspace.terminal.new": to("terminal-new"),
  "paseo.workspace.tab.close-current": to("tab-close"),
  "paseo.workspace.tab.reopen-closed": to("tab-reopen"),
  "paseo.workspace.tab.navigate.index": none(
    "tabs by number stay on Cmd+Alt+digit; in evil a count on g t picks one (3gt, the third)",
  ),
  "paseo.workspace.tab.previous": to("tab-prev"),
  "paseo.workspace.tab.next": to("tab-next"),
  "paseo.workspace.tab.open.changes": to("changes-open"),
  "paseo.workspace.tab.open.files": to("explorer-files"),
  "paseo.workspace.tab.open.pull-request": to("pull-request-open"),
  "paseo.workspace.tab.open.pull-request.side-pane": PULL_REQUEST_PLACE,
  "paseo.workspace.tab.open.pull-request.focused-pane": PULL_REQUEST_PLACE,
  "paseo.workspace.tab.rename-current": to("tab-rename"),
  "paseo.workspace.tab.reload-current": to("tab-reload"),
  "paseo.workspace.tab.copy-resume-command": to("yank-resume"),
  "paseo.workspace.tab.copy-id": to("yank-id"),
  "paseo.workspace.tab.copy-file-path": to("file-copy-path"),
  "paseo.workspace.tab.reveal-in-files": to("tab-reveal-in-files"),
  "paseo.workspace.tab.close-left": to("tab-close-left"),
  "paseo.workspace.tab.close-right": to("tab-close-right"),
  "paseo.workspace.tab.close-others": to("tab-close-others"),
  // Panes
  "paseo.workspace.pane.split.right": to("pane-split-right"),
  "paseo.workspace.pane.split.down": to("pane-split-down"),
  "paseo.workspace.pane.focus.left": to("pane-left"),
  "paseo.workspace.pane.focus.right": to("pane-right"),
  "paseo.workspace.pane.focus.up": to("pane-up"),
  "paseo.workspace.pane.focus.down": to("pane-down"),
  "paseo.workspace.pane.move-tab.left": to("tab-move-left"),
  "paseo.workspace.pane.move-tab.right": to("tab-move-right"),
  "paseo.workspace.pane.move-tab.up": to("tab-move-up"),
  "paseo.workspace.pane.move-tab.down": to("tab-move-down"),
  "paseo.workspace.pane.maximize.toggle": to("pane-maximize"),
  "paseo.workspace.pane.close": to("pane-close"),
  // Composer
  "paseo.agent.interrupt": to("agent-stop"),
  "paseo.message-input.focus": to("insert"),
  "paseo.message-input.model-toggle": to("model-picker"),
  "paseo.message-input.effort-cycle": to("effort-cycle"),
  "paseo.message-input.mode-cycle": to("mode-cycle"),
  "paseo.message-input.voice-toggle": to("voice-toggle"),
  "paseo.message-input.voice-mute-toggle": to("voice-mute-toggle"),
  "paseo.message-input.dictation-toggle": to("dictation-toggle"),
  "paseo.message-input.dictation-confirm": to("send"),
};
