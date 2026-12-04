// YPaseo fork: see YPASEO.md. A key capture: a surface that takes every key while it is open (the
// M-x palette now; help views, describe-key and hints later). While one is active the controller
// hands it each stroke before the sequence machine, which does not run, and stock never resolves
// the key. Focus leaving the surface, a route or tab change, the window
// blurring (unless the capture survives it) and evil switching off cancel it.
import type { KeyboardInputEvent } from "@/keyboard/internal/overlays";
import { useEvilUiStore } from "./store";

export interface EvilCapture {
  /** The status line's mode badge while it is active: "M-x", "HINTS", "KEY?", "HELP". */
  badge: string;
  /**
   * Every keydown while it is active, as a stroke. True: evil consumes it (preventDefault and
   * stopPropagation). False: the focused element gets it, as typing in the capture's own input.
   */
  onKey(stroke: string, event: KeyboardInputEvent): boolean;
  /** Something else ended it. The capture closes its surface without acting. */
  onCancel(): void;
  /** Its own DOM, so focus or a click inside it does not cancel it. */
  contains?(target: EventTarget | null): boolean;
  /** Stays open when the window loses focus, as Emacs keeps the minibuffer (M-x, help views). */
  survivesBlur?: boolean;
}

let current: EvilCapture | null = null;
const beginListeners = new Set<() => void>();
const changeListeners = new Set<(active: EvilCapture | null) => void>();

function publish() {
  useEvilUiStore.setState({ captureBadge: current?.badge ?? null });
  for (const listener of changeListeners) {
    listener(current);
  }
}

/** Makes capture the active one. Cancels an earlier capture, and (through the controller's
 * listener) a pending key sequence. */
export function beginEvilCapture(capture: EvilCapture): void {
  const previous = current;
  current = capture;
  publish();
  if (previous && previous !== capture) {
    previous.onCancel();
  }
  for (const listener of beginListeners) {
    listener();
  }
}

/** Ends capture after it acted or closed itself. Does nothing when it is not the active one. */
export function endEvilCapture(capture: EvilCapture): void {
  if (current !== capture) {
    return;
  }
  current = null;
  publish();
}

export function currentEvilCapture(): EvilCapture | null {
  return current;
}

/**
 * Cancels the active capture, calling its onCancel once. With a target (the element focus or a
 * click went to), a target inside the capture's own DOM leaves it open.
 */
export function cancelEvilCapture(target?: EventTarget | null): void {
  const capture = current;
  if (!capture) {
    return;
  }
  if (target !== undefined && capture.contains?.(target)) {
    return;
  }
  current = null;
  publish();
  capture.onCancel();
}

/** Calls listener whenever a capture begins; returns the unsubscribe function. */
export function onEvilCaptureBegin(listener: () => void): () => void {
  beginListeners.add(listener);
  return () => {
    beginListeners.delete(listener);
  };
}

/** Calls listener with the active capture (or null) whenever it changes; returns the unsubscribe. */
export function onEvilCaptureChange(listener: (active: EvilCapture | null) => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}
