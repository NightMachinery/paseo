// YPaseo fork: see YPASEO.md. Where focus goes back to when an evil surface (M-x, a help view)
// closes, so it returns to the state it was opened from: the text box and its caret in Insert,
// the selected box or the focused element in Normal.
import { isTextBox, selectBox, selectedTextBox } from "./focus.web";

export interface SurfaceReturn {
  /** The element that had focus when the surface opened (body counts as none). */
  focused: HTMLElement | null;
  /** The text box Escape had left selected, if any. */
  selected: HTMLElement | null;
}

/** Remembers the focus and the selected text box before a surface takes focus. */
export function takeSurfaceReturn(): SurfaceReturn {
  const active = document.activeElement;
  const focused = active instanceof HTMLElement && active !== document.body ? active : null;
  return { focused, selected: selectedTextBox() };
}

function blurSurface(surface: Element | null): void {
  const active = document.activeElement;
  if (surface && active instanceof HTMLElement && surface.contains(active)) {
    active.blur();
  }
}

/**
 * Puts focus back. picked: a command is about to run from the surface, so a text box it was
 * opened from stays selected (`i` goes back into it) instead of taking focus, and the command
 * acts in Normal mode. surface: the closing surface's root, whose focus is dropped first.
 */
export function restoreSurfaceReturn(input: {
  point: SurfaceReturn;
  picked: boolean;
  surface: Element | null;
}): void {
  const { point, picked, surface } = input;
  blurSurface(surface);
  const focused = point.focused?.isConnected ? point.focused : null;
  if (picked && focused && isTextBox(focused)) {
    selectBox(focused);
    return;
  }
  focused?.focus();
  const backInBox = focused !== null && isTextBox(focused);
  if (!backInBox && point.selected?.isConnected) {
    selectBox(point.selected);
  }
}
