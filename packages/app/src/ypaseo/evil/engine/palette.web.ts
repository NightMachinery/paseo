// YPaseo fork: see YPASEO.md. Opening and closing evil's M-x palette, a key capture (capture.ts):
// its input keeps typing, and the keys below move, run and close it. Closing without a pick puts
// focus back where it was, so M-x from the composer returns to the composer with its caret.
import type { KeyboardInputEvent } from "@/keyboard/internal/overlays";
import { beginEvilCapture, endEvilCapture, type EvilCapture } from "./capture";
import { isTextBox, selectBox } from "./focus.web";
import { useEvilUiStore } from "./store";

/** What the palette's UI does with a key: move the selection or run the selected command. */
export type PaletteKey = "next" | "previous" | "run";

const PALETTE_KEYS: Readonly<Record<string, PaletteKey | "close">> = {
  "C-n": "next",
  "C-j": "next",
  "<down>": "next",
  TAB: "next",
  "C-p": "previous",
  "C-k": "previous",
  "<up>": "previous",
  "S-TAB": "previous",
  RET: "run",
  ESC: "close",
  "C-g": "close",
  "C-[": "close",
};

let invoker: HTMLElement | null = null;
let keyListener: ((key: PaletteKey) => void) | null = null;

/** The palette UI's handler for its keys, while it is mounted. */
export function setPaletteKeyListener(listener: ((key: PaletteKey) => void) | null): void {
  keyListener = listener;
}

const PALETTE_CAPTURE: EvilCapture = {
  badge: "M-x",
  onKey(stroke: string, event: KeyboardInputEvent): boolean {
    const key = PALETTE_KEYS[stroke];
    if (key === "close") {
      closePalette({ picked: false });
      return true;
    }
    if (key) {
      keyListener?.(key);
      return true;
    }
    // Option changes the character on a Mac (Option-p types π); keep it out of the input.
    return event.altKey;
  },
  onCancel() {
    closePalette({ picked: false });
  },
  contains(target) {
    const scrim = document.querySelector(".ev-scrim");
    return target instanceof Node && scrim !== null && scrim.contains(target);
  },
};

export function openPalette(): void {
  const active = document.activeElement;
  invoker = active instanceof HTMLElement && isTextBox(active) ? active : null;
  useEvilUiStore.setState({ palette: { query: "", index: 0 } });
  beginEvilCapture(PALETTE_CAPTURE);
}

export function isPaletteOpen(): boolean {
  return useEvilUiStore.getState().palette !== null;
}

/** Closes the palette. picked: a command is about to run, so the invoking box stays selected
 * (`i` goes back into it) instead of taking focus again. */
export function closePalette(input: { picked: boolean }): void {
  endEvilCapture(PALETTE_CAPTURE);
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
