// YPaseo fork: see YPASEO.md. A paste in Normal mode goes into a composer instead of nowhere, and
// the mode stays Normal. In Normal no text box has focus, so a Cmd+V, or a dictation app that
// pastes its transcript with a synthetic Cmd+V, would otherwise land on the page body and be
// lost. The page cannot tell the two apart (both are real OS key events), so every plain-text
// paste in Normal mode is handled the same way.
//
// The text goes into the text box Escape left selected, when that is a composer, or else into
// the focused pane's composer, at the caret the box kept. It is inserted without focusing the
// box: keys after the paste are still Normal-mode commands. With no composer to take it (a
// terminal or file tab, a dialog open) the paste is left alone.

import { detectMode, isVisible, mainElement, selectedTextBox } from "./focus.web";

const COMPOSER_ROOT = '[data-testid="message-input-root"]';

function takesText(box: Element | null | undefined): box is HTMLTextAreaElement {
  return (
    box instanceof HTMLTextAreaElement &&
    box.closest(COMPOSER_ROOT) !== null &&
    isVisible(box) &&
    !box.disabled &&
    !box.readOnly
  );
}

/** The composer a Normal-mode paste goes into, or null. */
export function normalPasteTarget(): HTMLTextAreaElement | null {
  const selected = selectedTextBox();
  if (takesText(selected)) {
    return selected;
  }
  const box = mainElement()?.querySelector(`${COMPOSER_ROOT} textarea`);
  return takesText(box) ? box : null;
}

/** Puts text at the box's caret (over its selection) and tells React, without focusing it. */
export function insertAtCaret(box: HTMLTextAreaElement, text: string): void {
  const end = box.selectionEnd ?? box.value.length;
  const start = box.selectionStart ?? end;
  box.setRangeText(text, start, end, "end");
  box.setSelectionRange(start + text.length, start + text.length);
  box.dispatchEvent(
    new InputEvent("input", { bubbles: true, inputType: "insertFromPaste", data: text }),
  );
}

function onPaste(event: ClipboardEvent): void {
  if (event.defaultPrevented || detectMode().mode !== "normal") {
    return;
  }
  const text = event.clipboardData?.getData("text/plain");
  if (!text) {
    return;
  }
  const box = normalPasteTarget();
  if (!box) {
    return;
  }
  event.preventDefault();
  insertAtCaret(box, text);
}

/** Starts handling Normal-mode pastes; returns the stop function. */
export function attachNormalPaste(): () => void {
  document.addEventListener("paste", onPaste);
  return () => document.removeEventListener("paste", onPaste);
}
