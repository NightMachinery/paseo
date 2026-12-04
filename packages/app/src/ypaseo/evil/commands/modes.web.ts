// YPaseo fork: see YPASEO.md. Evil's own commands for modes and its surfaces: the Escape ladder,
// `i` back into the selected text box, M-x, the off switch and the help views M2 brings.

import { getEvilAppState, isWorkspaceShown } from "../engine/app-state";
import { detectMode, leaveTextBox, selectBox, selectedTextBox } from "../engine/focus.web";
import { openPalette } from "../engine/palette.web";
import { showEvilFeedback } from "../engine/store";
import { EVIL_SETTINGS_TEXT, toggleEvilEnabled } from "../settings";
import type { EvilCommandDefinition } from "./registry";
import { dispatchAction, runBindingAction } from "./stock";

/**
 * One rung of the Escape ladder per press. Stock dialogs, menus, the command center, IME
 * composition and the composer's `/` and `@` menus took their Escape before evil saw it, and a
 * pending sequence was cancelled by the machine. What is left, in order: leave the text box
 * (keeping it selected), clear the selection, then the page's own Escape (leaving Settings).
 * Escape never interrupts an agent: `C-c` in the composer and `, s` do that.
 */
function escapeOneStep(): boolean {
  const active = document.activeElement;
  if (detectMode().mode === "insert" && active instanceof HTMLElement) {
    leaveTextBox(active);
    return true;
  }
  if (selectedTextBox()) {
    selectBox(null);
    return true;
  }
  if (getEvilAppState().pathname.startsWith("/settings")) {
    return runBindingAction("settings.toggle", null);
  }
  return true;
}

/** `i`: back into the text box Escape left, or else into the focused pane's composer. */
function enterInsert(): boolean {
  const box = selectedTextBox();
  if (box) {
    selectBox(null);
    box.focus();
    return true;
  }
  if (!isWorkspaceShown()) {
    return false;
  }
  return dispatchAction({ id: "message-input.focus", scope: "message-input" });
}

function comingInM2(label: string): EvilCommandDefinition["run"] {
  return () => {
    showEvilFeedback(`${label} is coming in the next milestone`);
    return true;
  };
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
    run: enterInsert,
  },
  {
    id: "m-x",
    label: "Run a command by name",
    aliases: ["palette", "M-x"],
    run: () => {
      openPalette();
      return true;
    },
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
  { id: "cheatsheet", label: "Keyboard cheatsheet", run: comingInM2("The cheatsheet") },
  { id: "bindings", label: "Every active key", run: comingInM2("The binding list") },
  { id: "describe-key", label: "Describe a key", run: comingInM2("Describe key") },
  { id: "describe-command", label: "Describe a command", run: comingInM2("Describe command") },
];
