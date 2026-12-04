// YPaseo fork: see YPASEO.md. While a key capture is active (M-x, a help view, hints), evil sits on
// top of Paseo's overlay stack (keyboard/internal/overlays.ts) with the highest layer. Two things
// follow, with no upstream change:
// - the capture gets every key before any stock overlay under it, so Escape closes M-x before a
//   sidebar hover card that opened under it, and a stock menu never reads hint letters;
// - the stock focus trap stands down (it acts only for the top overlay, and evil's entry is not a
//   focus scope), so M-x can open above a stock sheet without closing it and losing its input.
// The stock pipeline offers each key to the top overlay before anything else, so the controller
// never offers a key to the capture a second time while this entry is registered.
import { overlays, type KeyboardInputEvent, type OverlayEntry } from "@/keyboard/internal/overlays";
import { strokeFromEvent } from "../keymap/chord";
import { currentEvilCapture } from "./capture";

const TOP_LAYER = Number.MAX_SAFE_INTEGER;

let removeEntry: (() => void) | null = null;

function offerToCapture(event: KeyboardInputEvent): boolean {
  const capture = currentEvilCapture();
  // The raw DOM event reaches overlays a second time through the web overlay listener, after the
  // stock pipeline offered its own copy; and keys forwarded from a browser webview are not evil's.
  if (!capture || event instanceof KeyboardEvent || "browserId" in event) {
    return false;
  }
  const stroke = strokeFromEvent(event);
  if (!stroke || !capture.onKey(stroke, event)) {
    return false;
  }
  event.preventDefault();
  return true;
}

const CAPTURE_ENTRY: OverlayEntry = {
  getLayer: () => TOP_LAYER,
  getKeys: () => [],
  onKeyDown: offerToCapture,
};

/** Whether evil's capture is registered as the top overlay now. */
export function isCaptureOverlayOn(): boolean {
  return removeEntry !== null;
}

/** Registers the capture entry while a capture is active and removes it when none is. */
export function syncCaptureOverlay(active: boolean): void {
  if (active && !removeEntry) {
    removeEntry = overlays.register(CAPTURE_ENTRY);
  } else if (!active && removeEntry) {
    const remove = removeEntry;
    removeEntry = null;
    remove();
  }
}

/** Whether evil's entry is the overlay on top (it always is while registered). */
export function isCaptureOverlayOnTop(): boolean {
  return removeEntry !== null && overlays.getTop() === CAPTURE_ENTRY;
}
