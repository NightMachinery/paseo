// YPaseo fork: see YPASEO.md. Evil's own commands for modes and its surfaces: the Escape ladder,
// `i` back into the selected text box, M-x and the off switch. The help views are in help.web.ts.

import { getEvilAppState, isWorkspaceShown } from "../engine/app-state";
import { detectMode, leaveTextBox, selectBox, selectedTextBox } from "../engine/focus.web";
import { noteModeChosen } from "../engine/keep-normal.web";
import { openPalette } from "../engine/palette.web";
import { EVIL_SETTINGS_TEXT, toggleEvilEnabled } from "../settings";
import { openFromStockDialog } from "./dialog.web";
import { clearListCursor } from "./list-adapters.web";
import { giveUpSaying } from "../../speech/say-it-state";
import { enterMarkedBox, escapeSpeech } from "./speech.web";
import type { EvilCommandDefinition } from "./registry";
import { dispatchAction, runBindingAction } from "./stock";

/**
 * One rung of the Escape ladder per press. Stock dialogs, menus, the command center, IME
 * composition and the composer's `/` and `@` menus took their Escape before evil saw it, and a
 * pending sequence was cancelled by the machine. What is left, in order: give up a running
 * recording of an exercise, leave the text box
 * (keeping it selected), clear the selection, then the page's own Escape (leaving Settings).
 * Escape never interrupts an agent: `C-c` in the composer and `, s` do that.
 */
function escapeOneStep(): boolean {
  if (giveUpSaying()) return true;
  const active = document.activeElement;
  // From raw mode only `C-\ C-n` gets here: the terminal, editor or page keeps Escape itself.
  const { mode } = detectMode();
  if ((mode === "insert" || mode === "raw") && active instanceof HTMLElement) {
    leaveTextBox(active);
    noteModeChosen("normal");
    return true;
  }
  if (selectedTextBox()) {
    selectBox(null);
    return true;
  }
  if (clearListCursor() || escapeSpeech()) {
    return true;
  }
  if (getEvilAppState().pathname.startsWith("/settings")) {
    return runBindingAction("settings.toggle", null);
  }
  return true;
}

/** `i`: back into the text box Escape left, else the marked exercise, else the focused pane's composer. */
function enterInsert(): boolean {
  const box = selectedTextBox();
  if (box) {
    selectBox(null);
    box.focus();
    return true;
  }
  if (enterMarkedBox()) {
    return true;
  }
  if (!isWorkspaceShown()) {
    return false;
  }
  return dispatchAction({ id: "message-input.focus", scope: "message-input" });
}

export const MODE_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "escape",
    label: "Back out one step",
    aliases: ["cancel", "normal mode"],
    run: escapeOneStep,
  },
  {
    id: "insert",
    label: "Into the text box",
    aliases: ["type", "composer", "focus input"],
    need: "a selected text box or an agent's composer",
    typing: true,
    run: enterInsert,
  },
  {
    id: "m-x",
    label: "Run a command by name",
    description:
      "Every command by name, most recently and most often run first. A count typed before it goes to the command run.",
    aliases: ["palette", "M-x"],
    // Repeatable only so a count typed before M-x reaches the command it runs.
    repeatable: true,
    // From a text box inside a stock sheet (Insert's M-x), M-x opens above the sheet.
    run: (count) =>
      openFromStockDialog(() => openPalette({ purpose: "run", count: count > 1 ? count : null })),
  },
  {
    id: "modal-keys-toggle",
    label: EVIL_SETTINGS_TEXT.toggleLabel,
    aliases: ["evil", "vim", "doom"],
    run: () => {
      toggleEvilEnabled();
      return true;
    },
  },
  {
    id: "app-reload",
    label: "Reload the app",
    aliases: ["refresh"],
    run: () => {
      window.location.reload();
      return true;
    },
  },
];
