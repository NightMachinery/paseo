// YPaseo fork: see YPASEO.md. Going somewhere never changes the mode. Stock focuses a composer,
// terminal or editor on its own when a pane, tab, workspace or page shows (at once, a frame
// later, or seconds later on a cold workspace), which would put a Normal-mode user in Insert.
// Evil keeps the mode the user chose (`userMode`) and leaves such a box again, keeping it
// selected for `i`, whenever the user is in Normal and nothing asked for Insert. No list of
// commands and no time window decides this, so any way of moving (a key, a picker, a stock
// dialog, a click on a sidebar row or a tab) keeps the mode.
//
// Insert is asked for only directly:
// - a pointer press inside the box (or its composer, terminal or editor);
// - a key whose own handling focuses the box at the same place (Tab traversal, a stock key that
//   focuses the composer);
// - an evil command whose purpose is typing (`typing` in its definition: `i`, a new agent).
// Fields of dialogs, sheets, find bars and evil's own surfaces are not guarded at all.
//
// What sets the mode the user chose: a key (the mode it was pressed in; keys inside a picker or
// a stock dialog keep the mode from before it opened, so its choice lands in that mode), Escape
// leaving a box, a pointer press outside text boxes (Normal, unless the press navigated: then
// the mode from before it holds, so a sidebar click from Insert lands in the new place's
// composer), and a focus the guard let through (Insert).
//
// From Insert, stock focuses the new place's composer itself only when it was just created; on a
// switch to an existing tab or workspace evil does it (`followIntoComposer`), once the new place
// has rendered, unless something there took focus first (a terminal).
//
// Late focus: a key typed in the moment a host focus the guard let through lands was meant for
// the mode the user saw, so the first key within LATE_FOCUS_MS of a composer focus nobody asked
// for leaves the box again and is read in Normal mode.

import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import type { EvilCommand } from "../commands/registry";
import { dispatchAction } from "../commands/stock";
import { getEvilAppState, subscribeEvilAppState } from "./app-state";
import { currentEvilCapture } from "./capture";
import {
  detectMode,
  focusedTabSignature,
  isStockDialogOpen,
  isTextBox,
  isVisible,
  leaveTextBox,
} from "./focus.web";

/** The mode a navigation keeps: Normal, or Insert in the new place's box. */
export type KeptMode = "normal" | "insert";

/** Where stock puts focus on its own when a place shows. */
const GUARDED_ROOT =
  '[data-testid="message-input-root"], .xterm, [data-testid="terminal-surface"], .cm-editor';
const PANE = '[data-testid^="workspace-pane-"]';
const NOT_GUARDED = '[role="dialog"], [aria-modal="true"], [data-menu-surface="true"]';

/** How soon after a composer took focus on its own a key still counts as typed in Normal mode:
 * about the time it takes to see the mode change. */
const LATE_FOCUS_MS = 300;

/** A composer focus with no key, click or evil command in this long before it was nobody's. */
const ASKED_WITHIN_MS = 1000;

/** How long evil keeps trying to put an Insert-mode user into the new place's composer: as long
 * as a cold workspace may take to show it. After that a stock focus is still let through. */
const FOLLOW_MS = 5000;

/** Frames a focus in the new place must hold before following stops: the old place's composer
 * can still be mounted for a frame. */
const SETTLED_FRAMES = 2;

let attached = false;

let userMode: KeptMode = "normal";

/** Insert asked for and not yet used: inside `root` (a pointer press), or anywhere (a command). */
let intent: { root: Element | null } | null = null;

/** A key being handled now, and the place it was pressed at. */
let keyTask: { place: string } | null = null;

/** A pointer press outside every text box: the mode before it and the place it was made at. */
let pointerExit: { mode: KeptMode; place: string } | null = null;

/** The times of the last two key presses, pointer presses or evil commands, as event time stamps
 * (taken before any handler ran, so a press whose handler moved focus is earlier than the focus). */
let inputTimes: [number, number] = [-Infinity, -Infinity];

let lateFocus: { box: HTMLElement; at: number } | null = null;

/** The place last seen, to notice a move. */
let lastPlace = "";

let followFrame = 0;

/** The place keys act on: the route, the workspace, its focused pane and that pane's tab. */
function place(): string {
  return `${getEvilAppState().pathname}|${focusedTabSignature()}`;
}

/** The mode the page shows now, as a navigation keeps it. */
function shownMode(): KeptMode {
  const { mode } = detectMode();
  return mode === "insert" || mode === "raw" ? "insert" : "normal";
}

/** The box stock may focus on its own: a composer, terminal or editor in a workspace pane. */
function guardedBox(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement) || !isTextBox(target)) {
    return null;
  }
  if (!target.closest(GUARDED_ROOT) || !target.closest(PANE) || target.closest(NOT_GUARDED)) {
    return null;
  }
  return target;
}

/** Whether keys now belong to a picker, help view or stock dialog, which keep the mode from
 * before they opened. */
function insideSurface(): boolean {
  return currentEvilCapture() !== null || isStockDialogOpen();
}

function noteInput(at: number): void {
  inputTimes = [inputTimes[1], at];
}

/** The mode the user chose, which a navigation keeps. */
export function keptMode(): KeptMode {
  return userMode;
}

/** The user chose a mode by other means than a key or a click (Escape left the box, a pick). */
export function noteModeChosen(mode: KeptMode): void {
  stopFollowing();
  userMode = mode;
  intent = null;
  pointerExit = null;
}

/** Evil is about to put focus in a text box for typing (a hint on a text box). */
export function noteInsertAsked(): void {
  intent = { root: null };
}

/**
 * Tells the guard which command evil is about to run (controller.web.ts's runEvilCommand). A
 * command whose purpose is typing may put focus in a box; any other leaves the mode as it is.
 */
export function noteEvilCommand(command: Pick<EvilCommand, "typing">): void {
  noteInput(performance.now());
  lateFocus = null;
  keyTask = null;
  intent = command.typing ? { root: null } : null;
}

/** The last input at or before a moment: the press that may have caused a focus then. */
function inputBefore(at: number): number {
  return inputTimes[1] <= at ? inputTimes[1] : inputTimes[0];
}

/** Whether a key arriving now comes in the moment a composer took focus nobody asked for (no
 * input in the second before it), so it was meant for the mode the user saw: Normal. */
function lateFocusApplies(): boolean {
  const focus = lateFocus;
  if (!focus || document.activeElement !== focus.box) {
    return false;
  }
  if (performance.now() - focus.at > LATE_FOCUS_MS) {
    return false;
  }
  return focus.at - inputBefore(focus.at) >= ASKED_WITHIN_MS;
}

/**
 * For a key arriving now: when a composer took focus on its own (no input in the second before)
 * a moment ago, leave it again so the key is read in Normal mode. True when it did.
 */
export function takeBackLateFocus(): boolean {
  const focus = lateFocus;
  const applies = lateFocusApplies();
  lateFocus = null;
  if (!focus || !applies) {
    return false;
  }
  leaveTextBox(focus.box);
  userMode = "normal";
  return true;
}

/** Whether a focus on box is one the user asked for, or keeps the mode they are in. */
function focusAccepted(box: HTMLElement): boolean {
  if (intent && (intent.root === null || intent.root.contains(box))) {
    return true;
  }
  const here = place();
  if (keyTask && keyTask.place === here) {
    return true;
  }
  const mode = pointerExit && pointerExit.place !== here ? pointerExit.mode : userMode;
  return mode === "insert";
}

function onFocusIn(event: FocusEvent): void {
  const box = guardedBox(event.target);
  if (!box) {
    lateFocus = null;
    return;
  }
  if (!focusAccepted(box)) {
    lateFocus = null;
    queueMicrotask(() => {
      if (document.activeElement === box) {
        leaveTextBox(box);
      }
    });
    return;
  }
  userMode = "insert";
  intent = null;
  pointerExit = null;
  // Coming from outside a text box, so from Normal mode (or nothing focused yet).
  lateFocus = isTextBox(event.relatedTarget instanceof Element ? event.relatedTarget : null)
    ? null
    : { box, at: performance.now() };
}

function onPointerDown(event: PointerEvent): void {
  noteInput(event.timeStamp);
  if (insideSurface()) {
    return;
  }
  const target = event.target instanceof Element ? event.target : null;
  const root = target?.closest(GUARDED_ROOT) ?? (isTextBox(target) ? target : null);
  if (root) {
    intent = { root };
    pointerExit = null;
    return;
  }
  intent = null;
  pointerExit = { mode: shownMode(), place: place() };
  userMode = "normal";
}

/** Whether a box the user can type in, or a raw surface, has focus and is on screen. */
function typingSurfaceFocused(): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body || !isVisible(active)) {
    return false;
  }
  return detectMode().mode !== "normal";
}

function stopFollowing(): void {
  if (followFrame) {
    cancelAnimationFrame(followFrame);
    followFrame = 0;
  }
}

/** After a move from Insert: into the new place's composer once it shows, unless something
 * there (a terminal, a dialog) has focus already. */
function followIntoComposer(): void {
  stopFollowing();
  const until = performance.now() + FOLLOW_MS;
  let settled = 0;
  const tick = () => {
    followFrame = 0;
    if (!attached || userMode !== "insert") {
      return;
    }
    if (typingSurfaceFocused()) {
      settled += 1;
    } else {
      settled = 0;
      if (!isStockDialogOpen() && currentEvilCapture() === null) {
        intent = { root: null };
        dispatchAction({ id: "message-input.focus", scope: "message-input" });
      }
    }
    if (settled < SETTLED_FRAMES && performance.now() < until) {
      followFrame = requestAnimationFrame(tick);
    }
  };
  followFrame = requestAnimationFrame(tick);
}

/** A move (route, workspace, pane or tab) keeps the mode; from Insert, follow into the new
 * place. A pointer press before it that navigated kept the mode from before the press. */
function onPlaceMaybeChanged(): void {
  const here = place();
  if (here === lastPlace) {
    return;
  }
  lastPlace = here;
  if (pointerExit && pointerExit.place !== here) {
    userMode = pointerExit.mode;
    pointerExit = null;
  }
  if (userMode === "insert") {
    followIntoComposer();
  }
}

/** Runs before any other key handler (see the registration below), so it sees the mode and the
 * place the key was pressed in. */
function onKeyDown(event: KeyboardEvent): void {
  if (!attached || !event.isTrusted) {
    return;
  }
  noteInput(event.timeStamp);
  if (insideSurface()) {
    return;
  }
  const here = place();
  const late = lateFocusApplies();
  // A press before this key that navigated kept the mode from before it.
  const navigated = pointerExit !== null && pointerExit.place !== here;
  if (navigated && pointerExit) {
    userMode = pointerExit.mode;
  } else if (late) {
    userMode = "normal";
  } else if (!followFrame) {
    // While following into a new place's composer, the box is not focused yet: still Insert.
    userMode = shownMode();
  }
  pointerExit = null;
  intent = null;
  const task = { place: here };
  keyTask = task;
  setTimeout(() => {
    if (keyTask === task) {
      keyTask = null;
    }
  }, 0);
}

// The stock keyboard source listens on window in the capture phase too, from an effect after the
// first render; registering when this module loads puts this listener ahead of it, so it reads
// the page as it was before any handler acted on the key.
if (typeof window !== "undefined") {
  window.addEventListener("keydown", onKeyDown, true);
}

/** Starts the guard's listeners; returns the stop function. */
export function attachKeepNormal(): () => void {
  attached = true;
  userMode = shownMode();
  lastPlace = place();
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("pointerdown", onPointerDown, true);
  const unsubscribeLayout = useWorkspaceLayoutStore.subscribe(onPlaceMaybeChanged);
  const unsubscribeApp = subscribeEvilAppState(onPlaceMaybeChanged);
  return () => {
    attached = false;
    stopFollowing();
    unsubscribeLayout();
    unsubscribeApp();
    document.removeEventListener("focusin", onFocusIn, true);
    document.removeEventListener("pointerdown", onPointerDown, true);
    intent = null;
    keyTask = null;
    pointerExit = null;
    lateFocus = null;
  };
}
