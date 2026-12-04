// YPaseo fork: see YPASEO.md. After an evil pane move, split, tab or workspace switch, stock
// focuses the target pane's composer, which would put a Normal-mode user in Insert so that the
// next C-w l types into the text box. Evil leaves that box again, keeping it selected for `i`.
// A click (any pointerdown) or any other evil command ends the guard, so `i` and a mouse click
// into a composer still enter Insert.

import { isTextBox, leaveTextBox } from "./focus.web";

const COMPOSER_ROOT = '[data-testid="message-input-root"]';

/** Commands after which the composer stock focuses is left again: they move where keys act. */
const KEEPS_NORMAL =
  /^(pane-|tab-(next|prev|close|move-)|workspace-(next|prev|\d$|switch)|region-|attention-|cursor-open$)/;

/** How long after such a command a composer taking focus is put back to Normal. Stock focuses
 * it after the pane or workspace renders, which on a cold workspace takes a moment. */
const KEEP_NORMAL_MS = 1500;

let keepNormalUntil = 0;

/** Tells the guard which command evil is about to run (controller.web.ts's runEvilCommand). */
export function noteEvilCommand(id: string): void {
  keepNormalUntil = KEEPS_NORMAL.test(id) ? performance.now() + KEEP_NORMAL_MS : 0;
}

function onFocusIn(event: FocusEvent): void {
  if (performance.now() > keepNormalUntil) {
    return;
  }
  const target = event.target;
  if (!(target instanceof HTMLElement) || !isTextBox(target) || !target.closest(COMPOSER_ROOT)) {
    return;
  }
  keepNormalUntil = 0;
  queueMicrotask(() => {
    if (document.activeElement === target) {
      leaveTextBox(target);
    }
  });
}

function onPointerDown(): void {
  keepNormalUntil = 0;
}

/** Starts the guard's listeners; returns the stop function. */
export function attachKeepNormal(): () => void {
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("pointerdown", onPointerDown, true);
  return () => {
    document.removeEventListener("focusin", onFocusIn, true);
    document.removeEventListener("pointerdown", onPointerDown, true);
    keepNormalUntil = 0;
  };
}
