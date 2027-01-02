// YPaseo fork: see YPASEO.md. The leader keys that act on what the page shows rather than on a
// stock shortcut: search in the focused surface (`/`), the tab and workspace menus, the git
// actions, the composer's attach menu, usage, copying the last reply, marking the workspace read,
// and C-n / C-p in a stock picker. Each runs the stock handler: a store or client call where one
// exists, the surface's own key, or the stock button or menu item it would press.
import { i18n } from "@/i18n/i18next";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { markWorkspacesRead } from "@/ypaseo/mark-all-read";
import { getEvilAppState, isWorkspaceShown } from "../engine/app-state";
import {
  isComposerMenuOpen,
  isStockDialogOpen,
  mainElement,
  stockDialogElement,
} from "../engine/focus.web";
import { deletePromptText, focusedPrompt } from "../engine/normal-paste.web";
import { showEvilFeedback } from "../engine/store";
import { pressTestId, primaryChord, sendKeyTo, visibleButtonNamed } from "./dom-actions.web";
import { killBackwardStart } from "./kill-backward";
import type { EvilCommandDefinition } from "./registry";
import { scrollTarget } from "./scroll.web";

export const PAGE_ACTION_TEXT = {
  markedRead: "Marked the workspace read",
  markReadFailed: "Could not mark the workspace read",
} as const;

const WORKSPACE = { when: isWorkspaceShown, need: "an open workspace" } as const;

// --- search ----------------------------------------------------------------------------------

/**
 * `/`: the focused surface's own find (the chat, the terminal or a source file), opened with the
 * platform's find key, which each of them listens for. False when nothing took it.
 */
function search(): boolean {
  const target = document.activeElement ?? document.body;
  return sendKeyTo(target, primaryChord("f"));
}

// --- the composer ----------------------------------------------------------------------------

/** SPC i f: the composer's attach menu (image, file, GitHub, plugins) in the focused pane. */
function attach(): boolean {
  return pressTestId(["message-input-attach-button"], mainElement());
}

/** Whether a stock picker is open over the composer or inside a stock dialog's search box. */
function isPickerOpen(): boolean {
  if (isComposerMenuOpen()) {
    return true;
  }
  const dialog = isStockDialogOpen() ? stockDialogElement() : null;
  return dialog !== null && dialog.querySelector("[data-combobox-option-index]") !== null;
}

// --- M-DEL in a text box ----------------------------------------------------------------------

/** The focused plain text box M-DEL edits: an input or textarea with a caret, null otherwise. */
function killTarget(): HTMLInputElement | HTMLTextAreaElement | null {
  const el = document.activeElement;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
    return null;
  }
  if (el.readOnly || el.disabled || el.selectionStart === null) {
    return null;
  }
  return el;
}

/**
 * M-DEL: deletes the blanks, line break, or word or punctuation run before the caret (a selection:
 * the selection). Through execCommand, so undo works and React sees an input event.
 */
function killWordBackward(count: number): boolean {
  if (focusedPrompt()) {
    return killWordBackwardInPrompt(count);
  }
  const el = killTarget();
  if (!el) {
    return false;
  }
  for (let n = 0; n < count; n++) {
    const end = el.selectionEnd ?? 0;
    const caret = el.selectionStart ?? end;
    const start = caret === end ? killBackwardStart(el.value, caret) : caret;
    if (start === end) {
      break;
    }
    el.setSelectionRange(start, end);
    if (!document.execCommand("delete")) {
      el.setRangeText("", start, end, "end");
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteWordBackward" }));
    }
  }
  return true;
}

function killWordBackwardInPrompt(count: number): boolean {
  for (let n = 0; n < count; n++) {
    const prompt = focusedPrompt();
    if (!prompt) return n > 0;
    const { text, selection } = prompt.snapshot;
    const isCaret = selection.start === selection.end;
    const start = isCaret ? killBackwardStart(text, selection.end) : selection.start;
    if (start === selection.end) break;
    deletePromptText(prompt.box, start, selection.end);
  }
  return true;
}

/** C-n / C-p in a text box: the open picker's own arrow keys. */
function pickerStep(key: "ArrowDown" | "ArrowUp", count: number): boolean {
  const target = document.activeElement;
  if (!target) {
    return false;
  }
  for (let i = 0; i < count; i += 1) {
    sendKeyTo(target, { key, code: key });
  }
  return true;
}

// --- the workspace ---------------------------------------------------------------------------

/** SPC d d: clears every agent's attention mark in the shown workspace, as its row menu does. */
function markRead(): boolean {
  const workspace = getEvilAppState().workspace;
  if (!workspace) {
    return false;
  }
  markWorkspacesRead([workspace], (serverId) => getHostRuntimeStore().getClient(serverId))
    .then(() => showEvilFeedback(PAGE_ACTION_TEXT.markedRead))
    .catch(() => showEvilFeedback(PAGE_ACTION_TEXT.markReadFailed));
  return true;
}

/**
 * Runs one of the shown workspace's git actions through its live command-center entry
 * ("workspace:git:push"), which runs the same handler as the git menu. False when the workspace
 * does not offer that action now (not a git workspace, nothing to push).
 */
function runGitAction(action: string): boolean {
  const id = `workspace:git:${action}`;
  const contribution = getEvilAppState().contributions.find((c) => c.id === id);
  if (!contribution) {
    return false;
  }
  void contribution.run?.();
  return true;
}

/** SPC g m: the git actions menu, in the workspace header or the changes panel. */
function gitMenu(): boolean {
  return pressTestId([
    "changes-primary-cta-caret",
    "changes-actions-menu-trigger",
    "changes-overflow-menu",
  ]);
}

// --- copying ---------------------------------------------------------------------------------

/** y y: the newest reply's own copy button (the same rich copy as clicking it). */
function yankLastTurn(): boolean {
  const chat = scrollTarget();
  if (!chat || chat.getAttribute("data-testid") !== "agent-chat-scroll") {
    return false;
  }
  chat.scrollTo({ top: chat.scrollHeight, behavior: "auto" });
  const label = i18n.t("message.actions.copyTurn");
  // The newest reply renders at the bottom once scrolled there.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const button = visibleButtonNamed(label, chat);
      if (button) {
        button.click();
        showEvilFeedback(YANK_TEXT.copied);
      } else {
        showEvilFeedback(YANK_TEXT.none);
      }
    }),
  );
  return true;
}

export const YANK_TEXT = {
  copied: "Copied the last reply",
  none: "No reply to copy on screen",
} as const;

// --- the commands ----------------------------------------------------------------------------

function gitCommand(id: string, label: string, action: string): EvilCommandDefinition {
  return {
    id,
    label,
    aliases: ["git"],
    ...WORKSPACE,
    need: `a git workspace that can ${action} now`,
    run: () => runGitAction(action),
  };
}

export const PAGE_ACTION_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "search",
    label: "Find in the focused chat, terminal or file",
    aliases: ["find", "search"],
    need: "a chat, terminal or file to search in the focused pane",
    run: search,
  },
  {
    id: "attach",
    label: "Attach to the message",
    aliases: ["image", "file", "github"],
    ...WORKSPACE,
    need: "an agent's composer in the focused pane",
    run: attach,
  },
  {
    id: "picker-next",
    label: "Next item in the open picker",
    when: isPickerOpen,
    need: "an open picker",
    passWhenUnavailable: true,
    repeatable: true,
    palette: false,
    run: (count) => pickerStep("ArrowDown", count),
  },
  {
    id: "picker-prev",
    label: "Previous item in the open picker",
    when: isPickerOpen,
    need: "an open picker",
    passWhenUnavailable: true,
    repeatable: true,
    palette: false,
    run: (count) => pickerStep("ArrowUp", count),
  },
  {
    id: "kill-word-backward",
    label: "Delete the word before the caret",
    description:
      "In a text box: delete the blanks before the caret, else the line break, else the word or punctuation run, never past the start of the line (as in Doom)",
    aliases: ["backward kill word", "delete word"],
    when: () => focusedPrompt() !== null || killTarget() !== null,
    need: "a text box",
    passWhenUnavailable: true,
    repeatable: true,
    palette: false,
    run: killWordBackward,
  },
  {
    id: "mark-all-read",
    label: "Mark the workspace read",
    aliases: ["clear attention", "read"],
    ...WORKSPACE,
    run: markRead,
  },
  {
    id: "workspace-menu",
    label: "The workspace's menu",
    ...WORKSPACE,
    need: "the workspace header shown",
    run: () => pressTestId(["workspace-header-menu-trigger"]),
  },
  {
    id: "workspace-open-in-editor",
    label: "Open the workspace in the editor",
    aliases: ["vscode", "cursor", "zed"],
    ...WORKSPACE,
    need: "an editor to open in (desktop app)",
    run: () => pressTestId(["workspace-open-in-editor-primary"]),
  },
  {
    id: "workspace-scripts",
    label: "The workspace's scripts",
    aliases: ["services", "run"],
    ...WORKSPACE,
    need: "a workspace with scripts",
    run: () => pressTestId(["workspace-scripts-button"]),
  },
  {
    id: "git-menu",
    label: "The git actions menu",
    aliases: ["commit", "push", "pull", "merge"],
    ...WORKSPACE,
    need: "a git workspace",
    run: gitMenu,
  },
  gitCommand("git-commit", "Commit", "commit"),
  gitCommand("git-push", "Push", "push"),
  gitCommand("git-pull", "Pull", "pull"),
  {
    id: "usage",
    label: "Usage and limits",
    aliases: ["quota", "limits"],
    need: "the sidebar open (SPC t b)",
    run: () => pressTestId(["sidebar-usage", "sidebar-usage-icon"]),
  },
  {
    id: "yank-last-turn",
    label: "Copy the last reply",
    aliases: ["copy turn", "copy message"],
    ...WORKSPACE,
    need: "an agent's chat in the focused pane",
    run: yankLastTurn,
  },
];
