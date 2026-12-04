// YPaseo fork: see YPASEO.md. Opening and closing evil's M-x palette. Closing without a pick puts
// focus back where it was, so M-x from the composer returns to the composer with its caret.
import { isTextBox, selectBox } from "./focus.web";
import { useEvilUiStore } from "./store";

let invoker: HTMLElement | null = null;

export function openPalette(): void {
  const active = document.activeElement;
  invoker = active instanceof HTMLElement && isTextBox(active) ? active : null;
  useEvilUiStore.setState({ palette: { query: "", index: 0 }, pending: [], count: "" });
}

export function isPaletteOpen(): boolean {
  return useEvilUiStore.getState().palette !== null;
}

/** Closes the palette. picked: a command is about to run, so the invoking box stays selected
 * (`i` goes back into it) instead of taking focus again. */
export function closePalette(input: { picked: boolean }): void {
  if (!isPaletteOpen()) {
    return;
  }
  useEvilUiStore.setState({ palette: null });
  const box = invoker;
  invoker = null;
  if (!box?.isConnected) {
    return;
  }
  if (input.picked) {
    selectBox(box);
  } else {
    box.focus();
  }
}
