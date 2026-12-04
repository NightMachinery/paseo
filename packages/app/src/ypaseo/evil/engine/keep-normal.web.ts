// YPaseo fork: see YPASEO.md. After an evil pane move, split, tab or workspace switch, stock
// focuses the target pane's composer, which would put a Normal-mode user in Insert so that the
// next C-w l types into the text box. Evil leaves that box again, keeping it selected for `i`.
// A click (any pointerdown) or any other evil command ends the guard, so `i` and a mouse click
// into a composer still enter Insert.
//
// Late focus: stock also focuses the composer on its own, with retries, some seconds after an
// agent opens. A key typed in the moment it lands was meant for the mode the user saw (Normal),
// so the first key within LATE_FOCUS_MS of a composer focus nobody asked for leaves the box again
// and is read in Normal mode, instead of being typed into it as text.

import { isTextBox, leaveTextBox } from "./focus.web";

const COMPOSER_ROOT = '[data-testid="message-input-root"]';

/** Commands after which the composer stock focuses is left again: they move where keys act. */
const KEEPS_NORMAL =
  /^(pane-|tab-(next|prev|close|move-)|workspace-(next|prev|\d$|switch)|region-|attention-|cursor-open$|recent-)/;

/** How long after such a command a composer taking focus is put back to Normal. Stock focuses
 * it after the pane or workspace renders, which on a cold workspace takes a moment. */
const KEEP_NORMAL_MS = 1500;

/** How soon after a composer took focus on its own a key still counts as typed in Normal mode:
 * about the time it takes to see the mode change. */
const LATE_FOCUS_MS = 300;

/** A composer focus with no key, click or evil command in this long before it was nobody's. */
const ASKED_WITHIN_MS = 1000;

let keepNormalUntil = 0;

/** The times of the last two key presses, pointer presses or evil commands, as event time stamps
 * (taken before any handler ran, so a press whose handler moved focus is earlier than the focus). */
let inputTimes: [number, number] = [-Infinity, -Infinity];

let lateFocus: { box: HTMLElement; at: number } | null = null;

function noteInput(at: number): void {
  inputTimes = [inputTimes[1], at];
}

/** Tells the guard which command evil is about to run (controller.web.ts's runEvilCommand). */
export function noteEvilCommand(id: string): void {
  keepNormalUntil = KEEPS_NORMAL.test(id) ? performance.now() + KEEP_NORMAL_MS : 0;
  noteInput(performance.now());
  lateFocus = null;
}

/** The last input at or before a moment: the press that may have caused a focus then. */
function inputBefore(at: number): number {
  return inputTimes[1] <= at ? inputTimes[1] : inputTimes[0];
}

/**
 * For a key arriving now: when a composer took focus on its own (no input in the second before)
 * a moment ago, leave it again so the key is read in Normal mode. True when it did.
 */
export function takeBackLateFocus(): boolean {
  const focus = lateFocus;
  lateFocus = null;
  if (!focus || document.activeElement !== focus.box) {
    return false;
  }
  if (performance.now() - focus.at > LATE_FOCUS_MS) {
    return false;
  }
  if (focus.at - inputBefore(focus.at) < ASKED_WITHIN_MS) {
    return false;
  }
  leaveTextBox(focus.box);
  return true;
}

function onFocusIn(event: FocusEvent): void {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !isTextBox(target) || !target.closest(COMPOSER_ROOT)) {
    lateFocus = null;
    return;
  }
  // Coming from outside a text box, so from Normal mode (or nothing focused yet).
  lateFocus = isTextBox(event.relatedTarget instanceof Element ? event.relatedTarget : null)
    ? null
    : { box: target, at: performance.now() };
  if (performance.now() > keepNormalUntil) {
    return;
  }
  keepNormalUntil = 0;
  queueMicrotask(() => {
    if (document.activeElement === target) {
      leaveTextBox(target);
    }
  });
}

function onPointerDown(event: PointerEvent): void {
  keepNormalUntil = 0;
  noteInput(event.timeStamp);
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.isTrusted) {
    noteInput(event.timeStamp);
  }
}

/** Starts the guard's listeners; returns the stop function. */
export function attachKeepNormal(): () => void {
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("keydown", onKeyDown, true);
  return () => {
    document.removeEventListener("focusin", onFocusIn, true);
    document.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("keydown", onKeyDown, true);
    keepNormalUntil = 0;
    lateFocus = null;
  };
}
