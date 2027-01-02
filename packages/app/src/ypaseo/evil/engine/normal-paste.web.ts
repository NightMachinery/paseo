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

import type { PromptEditorHandle } from "@/rich-text";
import { detectMode, isVisible, mainElement, selectedTextBox } from "./focus.web";

const COMPOSER_ROOT = '[data-testid="message-input-root"]';
const editors = new WeakMap<HTMLElement, PromptEditorHandle>();

export function registerEvilPromptEditor(element: HTMLElement, handle: PromptEditorHandle): () => void {
  editors.set(element, handle);
  return () => editors.delete(element);
}

function composerElement(box: Element | null): HTMLElement | null {
  const editor = box?.closest<HTMLElement>('[contenteditable="true"]');
  return editor && editor.closest(COMPOSER_ROOT) && isVisible(editor) && editors.has(editor)
    ? editor : null;
}

export function normalPasteTarget(): HTMLElement | null {
  const selected = composerElement(selectedTextBox());
  if (selected) return selected;
  const boxes = mainElement()?.querySelectorAll(COMPOSER_ROOT + ' [contenteditable="true"]') ?? [];
  for (const box of boxes) {
    const editor = composerElement(box);
    if (editor) return editor;
  }
  return null;
}

export function composerForText(): HTMLElement | null {
  return composerElement(document.activeElement) ?? normalPasteTarget();
}

export function textBeforeCaret(box: HTMLElement): string {
  const snapshot = editors.get(box)?.getSnapshot();
  return snapshot?.text.slice(0, snapshot.selection.start) ?? "";
}

export function insertAtCaret(box: HTMLElement, text: string): void {
  const clipboard = new DataTransfer();
  clipboard.setData("text/plain", text);
  box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: clipboard, cancelable: true }));
}

function onPaste(event: ClipboardEvent): void {
  const { clipboardData } = event;
  if (event.defaultPrevented || !clipboardData || detectMode().mode !== "normal") return;
  const box = normalPasteTarget();
  if (!box) return;
  const accepted = !box.dispatchEvent(new ClipboardEvent("paste", { clipboardData, cancelable: true }));
  if (accepted) event.preventDefault();
}

export function attachNormalPaste(): () => void {
  document.addEventListener("paste", onPaste);
  return () => document.removeEventListener("paste", onPaste);
}
