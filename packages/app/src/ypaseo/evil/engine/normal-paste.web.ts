// YPaseo fork: see YPASEO.md. A paste in Normal mode goes into a composer instead of nowhere, and
// the mode stays Normal. In Normal no text box has focus, so a Cmd+V, or a dictation app that
// pastes its transcript with a synthetic Cmd+V, would otherwise land on the page body and be
// lost. The page cannot tell the two apart (both are real OS key events), so every paste in Normal
// mode is handled the same way.
//
// Text goes into the text box Escape left selected, when that is a composer, or else into
// the focused pane's composer, at the caret the box kept. It is inserted without focusing the
// box: keys after the paste are still Normal-mode commands. With no composer to take it (a
// terminal or file tab, a dialog open) the paste is left alone.
//
// Images and files go to the same box's own paste handler, which attaches them as it does in
// Insert mode. What it does not take (a copied folder) falls back to the clipboard's text.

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
  // The pane also holds the composers of its hidden tabs, which may come first.
  const boxes = mainElement()?.querySelectorAll(`${COMPOSER_ROOT} textarea`) ?? [];
  return [...boxes].find(takesText) ?? null;
}

/** The composer text goes into now: the one being typed in, else where a Normal-mode paste goes. */
export function composerForText(): HTMLTextAreaElement | null {
  const active = document.activeElement;
  return takesText(active) ? active : normalPasteTarget();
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

/** Hands pasted files to the box's own paste handler; whether it took them. */
function attachFiles(box: HTMLTextAreaElement, clipboardData: DataTransfer): boolean {
  if (!clipboardData.types.includes("Files")) {
    return false;
  }
  // It does not bubble: only the composer should see it, not this module's own listener.
  return !box.dispatchEvent(new ClipboardEvent("paste", { clipboardData, cancelable: true }));
}

function onPaste(event: ClipboardEvent): void {
  const { clipboardData } = event;
  if (event.defaultPrevented || !clipboardData || detectMode().mode !== "normal") {
    return;
  }
  const box = normalPasteTarget();
  if (!box) {
    return;
  }
  if (attachFiles(box, clipboardData)) {
    event.preventDefault();
    return;
  }
  const text = clipboardData.getData("text/plain");
  if (!text) {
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
