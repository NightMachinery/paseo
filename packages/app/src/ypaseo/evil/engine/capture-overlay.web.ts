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

let registered = false;
let removeEntry: (() => void) | null = null;

/**
 * One key press can reach the overlay stack twice: through the stock pipeline (a copy of the DOM
 * event) and through the web overlay listener (the DOM event itself). The capture is offered each
 * DOM event once, and never the press that opened it (an `f` that starts hints over a menu would
 * otherwise be read as a hint label on its second arrival).
 */
const answered = new WeakMap<Event, boolean>();

/** The DOM event being dispatched now, which the pipeline's copy stands for. */
function domEventOf(event: KeyboardInputEvent): Event | null {
  if (event instanceof Event) {
    return event;
  }
  return typeof window.event === "object" ? window.event : null;
}

/** Marks the press being handled now as the one that opened a capture. */
export function noteCaptureOpened(): void {
  const event = typeof window.event === "object" ? window.event : null;
  if (event instanceof KeyboardEvent) {
    answered.set(event, false);
  }
}

function offerToCapture(event: KeyboardInputEvent): boolean {
  const capture = currentEvilCapture();
  // Keys forwarded from a browser webview are not evil's.
  if (!capture || "browserId" in event) {
    return false;
  }
  const dom = domEventOf(event);
  const earlier = dom ? answered.get(dom) : undefined;
  if (earlier !== undefined) {
    return earlier;
  }
  const stroke = strokeFromEvent(event);
  const consumed = stroke !== null && capture.onKey(stroke, event);
  if (dom) {
    answered.set(dom, consumed);
  }
  if (consumed) {
    event.preventDefault();
  }
  return consumed;
}

const CAPTURE_ENTRY: OverlayEntry = {
  manageFocus: false,
  getLayer: () => TOP_LAYER,
  getKeys: () => [],
  onKeyDown: offerToCapture,
};

/** Whether evil's capture entry is registered now. */
export function isCaptureOverlayOn(): boolean {
  return registered;
}

/**
 * Registers the capture entry while a capture is active and removes it when none is. Registering
 * notifies the overlay listeners at once (the controller among them), so the state is set first,
 * and an entry whose capture ended during that notification is removed straight away.
 */
export function syncCaptureOverlay(active: boolean): void {
  if (active && !registered) {
    registered = true;
    const remove = overlays.register(CAPTURE_ENTRY);
    if (registered) {
      removeEntry = remove;
    } else {
      remove();
    }
  } else if (!active && registered) {
    registered = false;
    const remove = removeEntry;
    removeEntry = null;
    remove?.();
  }
}

/** Whether evil's entry is the overlay on top (it always is while registered). */
export function isCaptureOverlayOnTop(): boolean {
  return overlays.getTop() === CAPTURE_ENTRY;
}
