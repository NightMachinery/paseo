// YPaseo fork: see YPASEO.md. Evil commands that run Paseo's own actions through the stock bridge
// (./stock.ts): the same handlers, guards and confirmations a stock shortcut or a command-center
// row runs.

import type { MessageInputKeyboardActionKind } from "@/keyboard/actions";
import type {
  KeyboardActionDefinition,
  WorkspacePanelTarget,
} from "@/keyboard/keyboard-action-dispatcher";
import { getEvilAppState, isWorkspaceShown } from "../engine/app-state";
import { focusedPaneTabCount } from "../engine/focus.web";
import { showEvilFeedback } from "../engine/store";
import type { AgentSheetKind } from "../../agent-sheet-target";
import type { EvilCommandDefinition } from "./registry";
import { visibleTestId, pressTestId } from "./dom-actions.web";
import { revealActiveSidebarRow } from "./sidebar-actions.web";
import { tabNumberFeedback, tabNumberTarget } from "./tab-number";
import {
  dispatchAction,
  runBindingAction,
  runContribution,
  type StaticContributionId,
} from "./stock";

const WORKSPACE = { when: isWorkspaceShown, need: "an open workspace" };
const COMPOSER = { when: isWorkspaceShown, need: "an agent's composer in the focused pane" };

interface WorkspaceDispatchInput {
  id: string;
  label: string;
  action: KeyboardActionDefinition;
  aliases?: readonly string[];
  need?: string;
  /** A new place made for typing: its text box enters Insert (engine/keep-normal.web.ts). */
  typing?: boolean;
}

function workspaceDispatch(input: WorkspaceDispatchInput): EvilCommandDefinition {
  return {
    id: input.id,
    label: input.label,
    aliases: input.aliases,
    ...WORKSPACE,
    need: input.need ?? WORKSPACE.need,
    typing: input.typing,
    run: () => dispatchAction(input.action),
  };
}

function openPanel(id: string, label: string, target: WorkspacePanelTarget): EvilCommandDefinition {
  return {
    id,
    label,
    ...WORKSPACE,
    run: () =>
      dispatchAction({
        id: "workspace.tab.open",
        scope: "workspace",
        target,
        placement: "supporting",
      }),
  };
}

/**
 * Runs `step` `left` more times, one per frame. The stock handlers read the active tab or
 * workspace from their last render, so a second step in the same tick would land where the first
 * one did.
 */
function stepOverFrames(step: () => boolean, left: number): void {
  if (left <= 0) {
    return;
  }
  requestAnimationFrame(() => {
    if (step()) {
      stepOverFrames(step, left - 1);
    }
  });
}

function tabStep(id: string, label: string, delta: 1 | -1): EvilCommandDefinition {
  function step(): boolean {
    return dispatchAction({ id: "workspace.tab.navigate-relative", scope: "workspace", delta });
  }
  return {
    id,
    label,
    ...WORKSPACE,
    repeatable: true,
    run: (count) => {
      if (!step()) {
        return false;
      }
      stepOverFrames(step, count - 1);
      return true;
    },
  };
}

/**
 * `g t`: the next tab, or with a count that tab of the focused pane (`3gt`, the third, as in Vim;
 * past the last, the last). The count is the command's argument, so a held key still steps.
 */
function tabNext(): EvilCommandDefinition {
  const step = tabStep("tab-next", "Next tab", 1);
  return {
    ...step,
    description: "Next tab. With a count, that tab of the pane: 3gt, the third.",
    takesCount: true,
    run: (count) => {
      if (count === 0) {
        return step.run(1);
      }
      const total = focusedPaneTabCount();
      const target = total === null ? null : tabNumberTarget(count, total);
      if (target === null) {
        return false;
      }
      if (
        !dispatchAction({
          id: "workspace.tab.navigate-index",
          scope: "workspace",
          index: target.index,
        })
      ) {
        return false;
      }
      const feedback = tabNumberFeedback(target);
      if (feedback !== null) {
        showEvilFeedback(feedback);
      }
      return true;
    },
  };
}

function workspaceStep(id: string, label: string, delta: 1 | -1): EvilCommandDefinition {
  function step(): boolean {
    const moved = runBindingAction("workspace.navigate.relative", { delta });
    if (moved) revealActiveSidebarRow();
    return moved;
  }
  return {
    id,
    label,
    aliases: ["sidebar", "workspace"],
    need: "workspaces in the sidebar",
    repeatable: true,
    run: (count) => {
      if (!step()) {
        return false;
      }
      stepOverFrames(step, count - 1);
      return true;
    },
  };
}

function workspaceByNumber(index: number): EvilCommandDefinition {
  return {
    id: `workspace-${index}`,
    label: `Workspace ${index} in the sidebar`,
    need: `a workspace number ${index} in the sidebar`,
    run: () => runBindingAction("workspace.navigate.index", { index }),
  };
}

function composer(
  id: string,
  label: string,
  kind: MessageInputKeyboardActionKind,
): EvilCommandDefinition {
  return { id, label, ...COMPOSER, run: () => runBindingAction("message-input.action", { kind }) };
}

function contribution(
  id: string,
  label: string,
  contributionId: StaticContributionId,
  need = "",
): EvilCommandDefinition {
  return { id, label, need, run: () => runContribution(contributionId) };
}

const MICROPHONE_WORDS = ["mic", "lock", "unlock", "dictation", "headset"];

const WORKSPACE_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

function undoRewindAction() {
  return getEvilAppState().contributions.find(
    (c) => c.id.startsWith("rewind:") && c.id.endsWith(":undo-rewind"),
  );
}

/** Opens a sheet of the focused agent's own settings (ypaseo/agent-sheet-target.ts). */
function agentSheetCommand(kind: AgentSheetKind, label: string, need: string) {
  const id = `workspace:tab:${kind}`;
  const find = () => getEvilAppState().contributions.find((c) => c.id === id);
  return {
    id: kind,
    label,
    need,
    when: () => Boolean(find()),
    run: () => {
      const action = find();
      if (!action) return false;
      void action.run?.();
      return true;
    },
  };
}

export const STOCK_COMMANDS: readonly EvilCommandDefinition[] = [
  agentSheetCommand(
    "message-delivery",
    "Message delivery",
    "a focused agent on a host with message delivery",
  ),
  {
    ...agentSheetCommand("chat-display", "Chat display", "a focused agent"),
    description:
      "How much of this agent's work its chat shows: everything, or tool calls or turns collapsed.",
    aliases: ["collapse", "fold", "full", "tool calls"],
  },
  {
    ...agentSheetCommand("follow-reply", "Follow replies", "a focused agent"),
    description: "How far this chat scrolls along with a reply: to its end, or to its first line.",
    aliases: ["scroll", "stop", "first line", "top"],
  },
  {
    ...agentSheetCommand(
      "compaction",
      "Compaction",
      "a focused agent on a host with compaction limits",
    ),
    description: "How full this agent's chat may get before it compacts.",
    aliases: ["compact", "context limit"],
  },
  {
    ...contribution(
      "workspace-compaction",
      "Workspace compaction",
      "workspace:workspace:compaction",
    ),
    need: "an open workspace on a host with compaction limits",
    description: "How full the chats of this workspace may get before they compact.",
    aliases: ["compact", "context limit"],
  },
  {
    id: "undo-rewind",
    label: "Undo rewind",
    need: "a focused agent on a host with rewind undo",
    when: () => Boolean(undoRewindAction()),
    run: () => {
      const action = undoRewindAction();
      if (!action) return false;
      void action.run?.();
      return true;
    },
  },
  {
    id: "update-agent-models",
    label: "Update agents to latest models",
    aliases: ["upgrade", "bump", "latest model"],
    run: () => runContribution("model-upgrade:update-agent-models"),
  },
  {
    id: "schedule-toggle-no-tools",
    label: "Toggle No tools for this schedule",
    need: "a schedule form with the No tools switch",
    when: () => Boolean(visibleTestId(["schedule-no-tools"])),
    run: () => pressTestId(["schedule-no-tools"]),
  },
  // Pickers and help.
  {
    id: "files-search",
    label: "Find a file",
    aliases: ["open file"],
    run: () => runBindingAction("command-center.files", null),
  },
  {
    id: "stock-shortcuts",
    label: "Paseo's keyboard shortcuts",
    aliases: ["help"],
    run: () => runBindingAction("shortcuts.dialog.toggle", null),
  },

  // Workspaces.
  workspaceStep("workspace-next", "Next workspace", 1),
  workspaceStep("workspace-prev", "Previous workspace", -1),
  ...WORKSPACE_NUMBERS.map(workspaceByNumber),
  {
    id: "workspace-pin",
    label: "Pin or unpin the workspace",
    ...WORKSPACE,
    run: () => runBindingAction("workspace.pin", null),
  },
  {
    id: "workspace-archive",
    label: "Archive the workspace",
    ...WORKSPACE,
    run: () => runBindingAction("workspace.archive", null),
  },
  {
    id: "workspace-archive-undo",
    label: "Undo the archive",
    need: "a workspace archived a moment ago",
    run: () => runBindingAction("workspace.archive.undo", null),
  },
  workspaceDispatch({
    id: "workspace-rename",
    label: "Rename the workspace",
    action: { id: "workspace.rename", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "workspace-setup",
    label: "Show the workspace setup",
    action: { id: "workspace.setup.show", scope: "workspace" },
    need: "a workspace whose setup is running",
  }),
  {
    id: "workspace-new",
    label: "New workspace",
    run: () => runBindingAction("workspace.new", null),
  },
  workspaceDispatch({
    id: "worktree-new",
    label: "New worktree",
    action: { id: "worktree.new", scope: "workspace" },
    need: "a git workspace",
  }),
  {
    id: "project-open",
    label: "Open a project",
    aliases: ["add project"],
    run: () => runBindingAction("agent.new", null),
  },
  contribution("session-import", "Import a session", "root:import-session"),

  // Tabs.
  tabNext(),
  tabStep("tab-prev", "Previous tab", -1),
  workspaceDispatch({
    id: "tab-close",
    label: "Close the tab",
    action: { id: "workspace.tab.close-current", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "tab-rename",
    label: "Rename the tab",
    action: { id: "workspace.tab.rename-current", scope: "workspace" },
    need: "an agent or terminal tab",
  }),
  workspaceDispatch({
    id: "tab-reload",
    label: "Reload the tab",
    action: { id: "workspace.tab.reload-current", scope: "workspace" },
    need: "a tab that can reload",
  }),
  workspaceDispatch({
    id: "tab-close-left",
    label: "Close tabs to the left",
    action: { id: "workspace.tab.close-left", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "tab-close-right",
    label: "Close tabs to the right",
    action: { id: "workspace.tab.close-right", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "tab-close-others",
    label: "Close other tabs",
    action: { id: "workspace.tab.close-others", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "tab-reveal-in-files",
    label: "Reveal the tab's file",
    action: { id: "workspace.tab.reveal-in-files", scope: "workspace" },
    need: "a file tab",
  }),
  workspaceDispatch({
    id: "tab-new",
    label: "New tab",
    action: { id: "workspace.tab.menu.open", scope: "workspace" },
    typing: true,
  }),
  workspaceDispatch({
    id: "agent-new",
    label: "New agent",
    action: { id: "workspace.agent.new", scope: "workspace" },
    typing: true,
  }),
  workspaceDispatch({
    id: "terminal-new",
    label: "New terminal",
    action: { id: "workspace.terminal.new", scope: "workspace" },
    typing: true,
  }),
  workspaceDispatch({
    id: "browser-new",
    label: "New browser",
    action: { id: "workspace.browser.new", scope: "workspace" },
    need: "the desktop app",
    typing: true,
  }),
  openPanel("changes-open", "Open changes", "changes"),
  openPanel("explorer-files", "Open files", "files"),
  openPanel("pull-request-open", "Open the pull request", "pull-request"),

  // Split panes.
  workspaceDispatch({
    id: "pane-left",
    label: "Pane to the left",
    action: { id: "workspace.pane.focus.left", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "pane-right",
    label: "Pane to the right",
    action: { id: "workspace.pane.focus.right", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "pane-up",
    label: "Pane above",
    action: { id: "workspace.pane.focus.up", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "pane-down",
    label: "Pane below",
    action: { id: "workspace.pane.focus.down", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "pane-split-right",
    label: "Split right",
    action: { id: "workspace.pane.split.right", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "pane-split-down",
    label: "Split down",
    action: { id: "workspace.pane.split.down", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "pane-close",
    label: "Close the pane",
    action: { id: "workspace.pane.close", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "tab-move-left",
    label: "Move the tab left",
    action: { id: "workspace.pane.move-tab.left", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "tab-move-right",
    label: "Move the tab right",
    action: { id: "workspace.pane.move-tab.right", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "tab-move-up",
    label: "Move the tab up",
    action: { id: "workspace.pane.move-tab.up", scope: "workspace" },
  }),
  workspaceDispatch({
    id: "tab-move-down",
    label: "Move the tab down",
    action: { id: "workspace.pane.move-tab.down", scope: "workspace" },
  }),

  // Pages.
  contribution("home", "Home", "root:home"),
  contribution("settings", "Settings", "root:settings"),
  contribution("sessions", "Sessions", "root:history"),
  contribution("schedules", "Schedules", "root:schedules"),

  // Toggles.
  {
    id: "sidebar-toggle",
    label: "Toggle the sidebar",
    run: () => runBindingAction("sidebar.toggle.left", null),
  },
  workspaceDispatch({
    id: "explorer-toggle",
    label: "Toggle the explorer",
    action: { id: "sidebar.toggle.right", scope: "workspace" },
  }),
  {
    id: "sidebars-toggle",
    label: "Toggle both sidebars",
    run: () => runBindingAction("sidebar.toggle.both", null),
  },
  {
    id: "focus-mode-toggle",
    label: "Toggle focus mode",
    aliases: ["maximize", "zoom"],
    ...WORKSPACE,
    run: () => runBindingAction("view.toggle.focus", null),
  },
  {
    id: "theme-cycle",
    label: "Next theme",
    aliases: ["dark", "light"],
    run: () => runBindingAction("theme.cycle", null),
  },
  contribution(
    "sidebar-grouping",
    "Group the sidebar by status or project",
    "root:sidebar-grouping",
  ),

  // The composer.
  composer("dictation-toggle", "Dictation", "dictation-toggle"),
  {
    id: "recent-dictations",
    label: "Recent dictations",
    aliases: ["voice", "recording", "copy audio"],
    run: () => runContribution("recent-dictations:recent-dictations"),
  },
  {
    id: "microphone-hold",
    label: "Keep the microphone open for some minutes",
    aliases: MICROPHONE_WORDS,
    run: () => runContribution("mic-hold:hold"),
  },
  {
    id: "microphone-release",
    label: "Release the microphone",
    aliases: MICROPHONE_WORDS,
    run: () => runContribution("mic-hold:release"),
  },
  {
    id: "microphone-hold-after-recording-toggle",
    label: "Turn keeping the microphone open after recordings on or off",
    aliases: MICROPHONE_WORDS,
    run: () => runContribution("mic-hold:after-recording"),
  },
  composer("voice-toggle", "Voice mode", "voice-toggle"),
  composer("voice-mute-toggle", "Mute or unmute voice mode", "voice-mute-toggle"),
  composer("mode-cycle", "Next agent mode", "mode-cycle"),
  composer("model-picker", "Choose the model", "model-toggle"),
  composer("effort-cycle", "Next thinking effort", "effort-cycle"),
  {
    id: "send",
    label: "Send the message",
    ...COMPOSER,
    run: () => dispatchAction({ id: "message-input.send", scope: "message-input" }),
  },
  {
    id: "agent-stop",
    label: "Stop the agent",
    aliases: ["interrupt", "cancel"],
    ...COMPOSER,
    need: "a running agent or dictation",
    run: () => dispatchAction({ id: "agent.interrupt", scope: "message-input" }),
  },
  {
    id: "transcript-open",
    label: "Open the transcript",
    ...WORKSPACE,
    need: "an agent tab in the desktop app",
    run: () => dispatchAction({ id: "ypaseo.transcript.open", scope: "global" }),
  },

  // Copying.
  workspaceDispatch({
    id: "yank-id",
    label: "Copy the tab's id",
    action: { id: "workspace.tab.copy-id", scope: "workspace" },
    need: "an agent or terminal tab",
  }),
  workspaceDispatch({
    id: "yank-resume",
    label: "Copy the resume command",
    action: { id: "workspace.tab.copy-resume-command", scope: "workspace" },
    need: "an agent tab",
  }),
  contribution(
    "yank-path",
    "Copy the workspace path",
    "workspace:workspace:copy-path",
    "an open workspace",
  ),
  contribution(
    "yank-branch",
    "Copy the branch name",
    "workspace:workspace:copy-branch-name",
    "a git workspace",
  ),
  contribution(
    "yank-browser-host",
    "Copy the browser host name",
    "root:copy-browser-host-name",
    "the desktop app with a host name",
  ),
];
