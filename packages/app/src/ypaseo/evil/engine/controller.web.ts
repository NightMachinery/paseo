// YPaseo fork: see YPASEO.md. Evil's DOM side: it turns a keydown from the stock pipeline into a
// stroke, asks the machine (./machine.ts) what it means in the current mode and region, carries
// out the effect, and keeps the status line's store current. It runs inside the stock pipeline's
// `beforeResolve` (keyboard/use-shortcuts.ts), after stock overlays, IME composition and shortcut
// capture had their turn. Returning true there stops stock resolving the key; evil consumes a key
// (preventDefault and stopPropagation) only when it acts on it.
//
// With modal keys off, the same hook reads the `:global` map and nothing else (attachEvilGlobalKeys),
// so M-x still opens the palette, in a text box too, where Option+X would otherwise type a
// character. Every other key goes to stock untouched.

import { subscribeOverlays } from "@/keyboard";
import type { KeyboardSourceInput } from "@/keyboard/internal/sources/contract";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { noteRecentKey } from "../commands/recent-places.web";
import { commandNeed, unavailableMessage, type EvilCommand } from "../commands/registry";
import { strokeFromEvent } from "../keymap/chord";
import {
  continuations,
  effective,
  type Continuation,
  type EffectiveMap,
  type Keymap,
} from "../keymap/effective";
import { GLOBAL_MAP } from "../keymap/keyfile";
import { isYpaseoEvilEnabled, useEvilSettingsStore } from "../settings";
import { getEvilAppState } from "./app-state";
import {
  contextsFor,
  detectMode,
  focusedTabSignature,
  isComposerMenuOpen,
  isStockDialogOpen,
  isTextBox,
  regionFromLayout,
  regionOf,
  selectBox,
  stackFor,
  tabKindIn,
} from "./focus.web";
import { attachNormalPaste } from "./normal-paste.web";
import {
  captureKind,
  effectiveFor,
  globalOnlyEnv,
  IDLE,
  step,
  type CommandEnv,
  type MachineEffect,
  type MachineEnv,
  type MachineState,
} from "./machine";
import {
  cancelEvilCapture,
  currentEvilCapture,
  onEvilCaptureBegin,
  onEvilCaptureChange,
} from "./capture";
import {
  isCaptureOverlayOn,
  isCaptureOverlayOnTop,
  noteCaptureOpened,
  syncCaptureOverlay,
} from "./capture-overlay.web";
import { noteEvilCommand, takeBackLateFocus } from "./keep-normal.web";
import { getEvilRuntime } from "./runtime.web";
import { showEvilFeedback, useEvilUiStore } from "./store";
import { webviewStrokes } from "./webview-prefixes";
import { setEvilWebviewStrokes } from "./webview-keys.web";

export const WHICH_KEY_DELAY_MS = 300;

let machine: MachineState = IDLE;
let stockChordPending = false;

/** Whether a stock multi-key shortcut is half typed (Cmd+K, then J). Its next key is stock's. */
export function setStockChordPending(pending: boolean): void {
  stockChordPending = pending;
}
let whichKeyTimer: ReturnType<typeof setTimeout> | null = null;
let attached = false;
/** Whether the off-mode keys (attachEvilGlobalKeys) are mounted. */
let globalAttached = false;
/** Whether the sequence half typed with modal keys off came from a browser tab's page. */
let globalSequenceFromPage = false;

/** Whether evil handles keys now: switched on, mounted, and not on a compact layout. */
export function isEvilActive(): boolean {
  return attached && isYpaseoEvilEnabled() && !getEvilAppState().isCompact;
}

/** Whether only the `:global` map is read: modal keys off, mounted, not on a compact layout. */
export function isEvilGlobalOnly(): boolean {
  return globalAttached && !isYpaseoEvilEnabled() && !getEvilAppState().isCompact;
}

function clearWhichKeyTimer() {
  if (whichKeyTimer) {
    clearTimeout(whichKeyTimer);
    whichKeyTimer = null;
  }
}

function resetSequence(): void {
  if (machine === IDLE && useEvilUiStore.getState().pending.length === 0) {
    return;
  }
  machine = IDLE;
  clearWhichKeyTimer();
  useEvilUiStore.setState({ pending: [], count: "", capture: null, whichKeyOpen: false });
  syncWebviewStrokes();
}

// A capture takes over the keys, so a half-typed sequence ends when one begins.
onEvilCaptureBegin(resetSequence);

/**
 * Cancels a half-typed sequence or count only. A keys.edn reload does this: the keys may mean
 * something else now, while an open M-x or help view stays (each shows the keymap in force).
 */
export function cancelPendingSequence(): void {
  resetSequence();
  syncWebviewStrokes();
}

const rawMaps = new WeakMap<Keymap, EffectiveMap>();
const globalMaps = new WeakMap<Keymap, EffectiveMap>();

/** The maps a focused page is read with: `:raw` above `:global`, or `:global` alone when off. */
function pageMapOf(keymap: Keymap, globalOnly: boolean): EffectiveMap {
  const cache = globalOnly ? globalMaps : rawMaps;
  let map = cache.get(keymap);
  if (!map) {
    map = effective(keymap, globalOnly ? [GLOBAL_MAP] : ["raw", GLOBAL_MAP]);
    cache.set(keymap, map);
  }
  return map;
}

/**
 * Tells the desktop app which keys a browser tab's page must hand over (webview-prefixes.ts): the
 * next strokes of a sequence half typed from the page, else the strokes that start a `:raw` or
 * `:global` sequence; with modal keys off, a `:global` one only, and none on a compact layout.
 */
function syncWebviewStrokes(): void {
  const active = isEvilActive();
  if (!active && !isEvilGlobalOnly()) {
    setEvilWebviewStrokes([]);
    return;
  }
  const pageSequence = active
    ? useEvilUiStore.getState().rawSurface === "web"
    : globalSequenceFromPage;
  const fromPage = machine.pending.length > 0 && pageSequence;
  const idleMap = pageMapOf(getEvilRuntime().keymap, !active);
  const map = fromPage && machine.frozen ? machine.frozen : idleMap;
  setEvilWebviewStrokes(webviewStrokes(map, fromPage ? machine.pending : []));
}

/**
 * Cancels a pending sequence or count and the active key capture, as a focus, route, tab, window
 * or overlay change does. target: where focus or a click went, which a capture may own.
 */
export function cancelPending(target?: EventTarget | null): void {
  resetSequence();
  cancelEvilCapture(target);
}

/** Brings the mode, region, tab kind and contexts in the store up to date with the page. */
export function syncEvilState(): void {
  const ui = useEvilUiStore.getState();
  const { mode, rawSurface } = currentEvilCapture()
    ? { mode: ui.mode, rawSurface: ui.rawSurface }
    : detectMode();
  const region = regionFromLayout(ui.region);
  const tabKind = tabKindIn(region);
  const contexts = contextsFor(region, tabKind);
  const sameContexts =
    contexts.length === ui.contexts.length && contexts.every((c, i) => ui.contexts[i] === c);
  const changed =
    mode !== ui.mode ||
    rawSurface !== ui.rawSurface ||
    region !== ui.region ||
    tabKind !== ui.tabKind ||
    !sameContexts;
  if (changed) {
    useEvilUiStore.setState({ mode, rawSurface, region, tabKind, contexts });
  }
}

function environment(): MachineEnv {
  if (!isEvilActive() && isEvilGlobalOnly()) {
    return globalOnlyEnv(commandEnvironment());
  }
  syncEvilState();
  const ui = useEvilUiStore.getState();
  return {
    ...commandEnvironment(),
    mode: ui.mode,
    stack: stackFor(ui.mode, ui.region, ui.tabKind),
    contexts: ui.contexts,
  };
}

function commandEnvironment(): CommandEnv {
  const { registry, keymap } = getEvilRuntime();
  return {
    keymap,
    need(id) {
      const command = registry.get(id);
      return command ? commandNeed(command) : `No command ${id}`;
    },
    isRepeatable: (id) => registry.get(id)?.repeatable ?? false,
    takesCount: (id) => registry.get(id)?.takesCount ?? false,
    passesWhenUnavailable: (id) => registry.get(id)?.passWhenUnavailable ?? false,
  };
}

/** What may follow the pending sequence now, for which-key. Components pass the pending
 * sequence they render, so the React Compiler sees the dependency. */
export function pendingContinuations(pending: readonly string[]): Continuation[] {
  if (pending.length === 0) {
    return [];
  }
  const { registry } = getEvilRuntime();
  const map = machine.frozen ?? effectiveFor(environment());
  return continuations(map, pending, {
    label: (id) => registry.get(id)?.label ?? id,
    applies: (id) => registry.get(id)?.when() ?? false,
  });
}

/** The label of a pending prefix ("tab" for SPC b, "go" for g), or "". */
export function pendingLabel(pending: readonly string[]): string {
  return machine.frozen?.labels.get(pending.join(" ")) ?? "";
}

function commandCount(command: EvilCommand, count: number | null): number {
  if (command.takesCount) {
    return count ?? 0;
  }
  return command.repeatable ? (count ?? 1) : 1;
}

/** Runs a command by id, as its key would; reports why when it cannot run here. `count` is the
 * one typed, or null when none was. */
export function runEvilCommand(id: string, count: number | null = null): void {
  const command = getEvilRuntime().registry.get(id);
  if (!command) {
    showEvilFeedback(`No command ${id}`);
    return;
  }
  const need = commandNeed(command);
  if (need !== null) {
    showEvilFeedback(need);
    return;
  }
  noteEvilCommand(command);
  const ran = command.run(commandCount(command, count));
  if (!ran) {
    showEvilFeedback(unavailableMessage(command));
  }
  queueMicrotask(syncEvilState);
}

function apply(effect: MachineEffect | null) {
  const { keymap } = getEvilRuntime();
  const pending = machine.pending;
  useEvilUiStore.setState({
    pending,
    count: machine.count,
    capture: captureKind(keymap, pending),
  });
  if (pending.length === 0) {
    clearWhichKeyTimer();
    useEvilUiStore.setState({ whichKeyOpen: false });
  }
  if (!effect) {
    return;
  }
  if (effect.kind === "pending" && pending.length > 0) {
    clearWhichKeyTimer();
    whichKeyTimer = setTimeout(() => {
      whichKeyTimer = null;
      useEvilUiStore.setState({ whichKeyOpen: true });
    }, WHICH_KEY_DELAY_MS);
  } else if (effect.kind === "report") {
    showEvilFeedback(effect.text);
  } else if (effect.kind === "run") {
    runEvilCommand(effect.command, effect.count);
  }
}

function consume(input: KeyboardSourceInput): true {
  input.event.preventDefault();
  input.event.stopPropagation();
  return true;
}

/** Whether a browser tab's page has focus, so a key it handed over is a raw-surface key. */
function isPageFocused(): boolean {
  syncEvilState();
  const ui = useEvilUiStore.getState();
  return ui.mode === "raw" && ui.rawSurface === "web";
}

/** Whether Insert mode should leave this C-c to the text box: it has text selected to copy. */
function hasSelectedText(): boolean {
  const active = document.activeElement;
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) {
    return (active.selectionEnd ?? 0) > (active.selectionStart ?? 0);
  }
  if (active instanceof HTMLElement && active.isContentEditable) {
    return document.getSelection()?.isCollapsed === false;
  }
  return false;
}

/** A key while M-x, a help view or hints are open; a page's keys stay the page's. */
function captureKey(input: KeyboardSourceInput, stroke: string, fromPage: boolean): boolean {
  const capture = currentEvilCapture();
  if (!capture || fromPage) {
    return false;
  }
  // The capture's overlay entry was offered this key first (capture-overlay.web.ts).
  if (isCaptureOverlayOn()) {
    return true;
  }
  return capture.onKey(stroke, input.event) ? consume(input) : true;
}

const ESCAPES: ReadonlySet<string> = new Set(["ESC", "C-g", "C-["]);

/** The answer for a key that evil leaves alone in a text box; null for any other. */
function keptInInsert(stroke: string): boolean | null {
  if (ESCAPES.has(stroke) && isComposerMenuOpen()) return true;
  if (stroke === "C-c" && hasSelectedText()) return false;
  return null;
}

/**
 * Evil's part of a keydown. True: stock must not resolve the key (evil consumed it, or left it to
 * the focused element on purpose). False: stock handles it as if evil were off.
 */
export function handleEvilKey(input: KeyboardSourceInput): boolean {
  if (!isEvilActive()) {
    return handleGlobalOnlyKey(input);
  }
  const event = input.event;
  const stroke = strokeFromEvent(event);
  if (!stroke) {
    return false;
  }
  // A key a browser tab's page handed over: evil reads it only while that page is the raw
  // surface in focus (the exit chord); stock's own shortcuts from the page stay stock's.
  const fromPage = "browserId" in event;
  if (fromPage && !isPageFocused()) {
    return false;
  }
  if (currentEvilCapture()) {
    return captureKey(input, stroke, fromPage);
  }
  noteRecentKey(stroke, event);
  if (stockChordPending && machine.pending.length === 0) {
    return false;
  }
  if (!fromPage && !event.isComposing) {
    takeBackLateFocus();
  }
  const env = environment();
  const escapes = ESCAPES.has(stroke);
  if (env.mode === "insert" && machine.pending.length === 0) {
    const kept = keptInInsert(stroke);
    if (kept !== null) return kept;
  }
  const result = step(env, machine, { stroke, repeat: event.repeat });
  machine = result.state;
  apply(result.effect);
  syncWebviewStrokes();
  if (result.consumed) {
    return consume(input);
  }
  // Escape outside a text box never reaches stock, whose Escape interrupts the running agent.
  return escapes && env.mode === "normal";
}

/**
 * A keydown with modal keys on but evil not handling keys (compact layout, unmounted): nothing.
 * With modal keys off: an open M-x or help view takes it as with them on; otherwise only
 * a `:global` chord is read (machine.ts's globalOnlyEnv), and anything else is stock's.
 */
function handleGlobalOnlyKey(input: KeyboardSourceInput): boolean {
  if (!isEvilGlobalOnly()) {
    return false;
  }
  const event = input.event;
  const stroke = strokeFromEvent(event);
  if (!stroke) {
    return false;
  }
  const fromPage = "browserId" in event;
  if (currentEvilCapture()) {
    return captureKey(input, stroke, fromPage);
  }
  if (stockChordPending && machine.pending.length === 0) {
    return false;
  }
  if (machine.pending.length === 0) {
    globalSequenceFromPage = fromPage;
  }
  const result = step(environment(), machine, { stroke, repeat: event.repeat });
  machine = result.state;
  apply(result.effect);
  syncWebviewStrokes();
  return result.consumed ? consume(input) : false;
}

function onFocusIn(event: FocusEvent) {
  const region = regionOf(event.target);
  if (region) {
    useEvilUiStore.setState({ region });
  }
  if (isTextBox(document.activeElement)) {
    selectBox(null);
  }
  cancelPending(event.target);
  syncEvilState();
}

function onFocusOut() {
  queueMicrotask(syncEvilState);
}

/** What the pointer is pressing, from its pointerdown until the task after its release. A region
 * change while it is set came from the press, and must not scroll a list (nav-watch.web.ts). */
let pressTarget: Element | null = null;
let pressClear = 0;

/** The element under a pointer press in progress, or null. */
export function pointerPressTarget(): Element | null {
  return pressTarget;
}

function onPointerDown(event: PointerEvent) {
  window.clearTimeout(pressClear);
  pressTarget = event.target instanceof Element ? event.target : null;
  const region = regionOf(event.target);
  if (region) {
    useEvilUiStore.setState({ region });
  }
  cancelPending(event.target);
}

function onPointerUp() {
  window.clearTimeout(pressClear);
  pressClear = window.setTimeout(() => {
    pressTarget = null;
  }, 0);
}

/** Switching to another app cancels a half-typed sequence, and a capture unless it survives. */
function onWindowBlur() {
  resetSequence();
  if (!currentEvilCapture()?.survivesBlur) {
    cancelEvilCapture();
  }
}

function onGlobalOnlyFocusOrPress(event: Event) {
  cancelPending(event.target);
}

/** A stock dialog, sheet or menu that comes out on top of a capture cancels it (see below). */
function onOverlaysChanged() {
  resetSequence();
  if (!isCaptureOverlayOnTop() && isStockDialogOpen()) {
    cancelEvilCapture();
  }
}

/**
 * With modal keys off: reads the `:global` map (handleGlobalOnlyKey) and keeps M-x and the help
 * views it opens working, with none of the mode, region or focus tracking. Returns the stop
 * function. attachEvilController replaces it when modal keys are on.
 */
export function attachEvilGlobalKeys(): () => void {
  globalAttached = true;
  document.addEventListener("focusin", onGlobalOnlyFocusOrPress);
  document.addEventListener("pointerdown", onGlobalOnlyFocusOrPress, true);
  window.addEventListener("blur", onWindowBlur);
  const unsubscribeOverlays = subscribeOverlays(onOverlaysChanged);
  const unsubscribeCapture = onEvilCaptureChange((active) => syncCaptureOverlay(active !== null));
  const unsubscribeBegin = onEvilCaptureBegin(noteCaptureOpened);
  const unsubscribeSettings = useEvilSettingsStore.subscribe(syncWebviewStrokes);
  syncWebviewStrokes();
  return () => {
    globalAttached = false;
    cancelPending();
    globalSequenceFromPage = false;
    document.removeEventListener("focusin", onGlobalOnlyFocusOrPress);
    document.removeEventListener("pointerdown", onGlobalOnlyFocusOrPress, true);
    window.removeEventListener("blur", onWindowBlur);
    unsubscribeOverlays();
    unsubscribeCapture();
    unsubscribeBegin();
    unsubscribeSettings();
    syncCaptureOverlay(false);
    setEvilWebviewStrokes([]);
  };
}

/** Starts listening to focus and layout changes; returns the stop function. */
export function attachEvilController(): () => void {
  attached = true;
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("pointerup", onPointerUp, true);
  document.addEventListener("pointercancel", onPointerUp, true);
  window.addEventListener("blur", onWindowBlur);
  const detachNormalPaste = attachNormalPaste();
  let focusedTab = focusedTabSignature();
  const unsubscribeLayout = useWorkspaceLayoutStore.subscribe(() => {
    const next = focusedTabSignature();
    if (next !== focusedTab) {
      focusedTab = next;
      cancelPending();
      if (useEvilUiStore.getState().region === "explorer") {
        useEvilUiStore.setState({ region: "main" });
      }
      syncEvilState();
    }
  });
  // A stock dialog, sheet or menu opening ends a half-typed sequence. It cancels a capture only
  // when it comes out on top of it; a hover card is not a dialog, and evil's own capture entry sits
  // above every stock overlay while it is registered.
  const unsubscribeOverlays = subscribeOverlays(() => {
    onOverlaysChanged();
    syncEvilState();
  });
  const unsubscribeCapture = onEvilCaptureChange((active) => syncCaptureOverlay(active !== null));
  const unsubscribeBegin = onEvilCaptureBegin(noteCaptureOpened);
  const unsubscribeSettings = useEvilSettingsStore.subscribe(syncWebviewStrokes);
  syncEvilState();
  syncWebviewStrokes();
  return () => {
    attached = false;
    cancelPending();
    selectBox(null);
    document.removeEventListener("focusin", onFocusIn);
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("pointerup", onPointerUp, true);
    document.removeEventListener("pointercancel", onPointerUp, true);
    window.clearTimeout(pressClear);
    pressTarget = null;
    window.removeEventListener("blur", onWindowBlur);
    detachNormalPaste();
    unsubscribeLayout();
    unsubscribeOverlays();
    unsubscribeCapture();
    unsubscribeBegin();
    unsubscribeSettings();
    syncCaptureOverlay(false);
    setEvilWebviewStrokes([]);
  };
}
