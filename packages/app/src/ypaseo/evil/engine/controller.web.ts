// YPaseo fork: see YPASEO.md. Evil's DOM side: it turns a keydown from the stock pipeline into a
// stroke, asks the machine (./machine.ts) what it means in the current mode and region, carries
// out the effect, and keeps the status line's store current. It runs inside the stock pipeline's
// `beforeResolve` (keyboard/use-shortcuts.ts), after stock overlays, IME composition and shortcut
// capture had their turn. Returning true there stops stock resolving the key; evil consumes a key
// (preventDefault and stopPropagation) only when it acts on it.

import { hasActiveOverlay, subscribeOverlays } from "@/keyboard";
import type { KeyboardSourceInput } from "@/keyboard/internal/sources/contract";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { commandNeed, unavailableMessage } from "../commands/registry";
import { strokeFromEvent } from "../keymap/chord";
import { continuations, type Continuation } from "../keymap/effective";
import { isYpaseoEvilEnabled } from "../settings";
import { getEvilAppState } from "./app-state";
import {
  contextsFor,
  detectMode,
  focusedTabSignature,
  isComposerMenuOpen,
  isTextBox,
  regionFromLayout,
  regionOf,
  selectBox,
  stackFor,
  tabKindIn,
} from "./focus.web";
import {
  captureKind,
  effectiveFor,
  IDLE,
  step,
  type MachineEffect,
  type MachineEnv,
  type MachineState,
} from "./machine";
import { closePalette, isPaletteOpen } from "./palette.web";
import { getEvilRuntime } from "./runtime.web";
import { showEvilFeedback, useEvilUiStore } from "./store";

export const WHICH_KEY_DELAY_MS = 300;

let machine: MachineState = IDLE;
let whichKeyTimer: ReturnType<typeof setTimeout> | null = null;
let attached = false;

/** Whether evil handles keys now: switched on, mounted, and not on a compact layout. */
export function isEvilActive(): boolean {
  return attached && isYpaseoEvilEnabled() && !getEvilAppState().isCompact;
}

function clearWhichKeyTimer() {
  if (whichKeyTimer) {
    clearTimeout(whichKeyTimer);
    whichKeyTimer = null;
  }
}

/** Cancels a pending sequence or count, as a focus, route, window or overlay change does. */
export function cancelPending(): void {
  if (machine === IDLE && useEvilUiStore.getState().pending.length === 0) {
    return;
  }
  machine = IDLE;
  clearWhichKeyTimer();
  useEvilUiStore.setState({ pending: [], count: "", capture: null, whichKeyOpen: false });
}

/** Brings the mode, region, tab kind and contexts in the store up to date with the page. */
export function syncEvilState(): void {
  const ui = useEvilUiStore.getState();
  const { mode, rawSurface } = isPaletteOpen()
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
  syncEvilState();
  const ui = useEvilUiStore.getState();
  const { registry, keymap } = getEvilRuntime();
  return {
    mode: ui.mode,
    keymap,
    stack: stackFor(ui.mode, ui.region, ui.tabKind),
    contexts: ui.contexts,
    need(id) {
      const command = registry.get(id);
      return command ? commandNeed(command) : `No command ${id}`;
    },
    isRepeatable: (id) => registry.get(id)?.repeatable ?? false,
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

/** Runs a command by id, as its key would; reports why when it cannot run here. */
export function runEvilCommand(id: string, count = 1): void {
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
  const ran = command.run(command.repeatable ? count : 1);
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

// The palette's input keeps typing; these keys move, run and close it. Its UI reads them.
export type PaletteKey = "next" | "previous" | "run" | "close";

let paletteKeyListener: ((key: PaletteKey) => void) | null = null;

export function setPaletteKeyListener(listener: ((key: PaletteKey) => void) | null): void {
  paletteKeyListener = listener;
}

const PALETTE_KEYS: Readonly<Record<string, PaletteKey>> = {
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

function paletteKey(input: KeyboardSourceInput, stroke: string): boolean {
  const key = PALETTE_KEYS[stroke];
  if (key) {
    if (key === "close") {
      closePalette({ picked: false });
    } else {
      paletteKeyListener?.(key);
    }
    return consume(input);
  }
  // Option changes the character on a Mac (Option-p types π); keep it out of the input.
  if (input.event.altKey) {
    return consume(input);
  }
  return false;
}

/** Whether Insert mode should leave this C-c to the text box: it has text selected to copy. */
function hasSelectedText(): boolean {
  const active = document.activeElement;
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) {
    return (active.selectionEnd ?? 0) > (active.selectionStart ?? 0);
  }
  return false;
}

/**
 * Evil's part of a keydown. True: stock must not resolve the key (evil consumed it, or left it to
 * the focused element on purpose). False: stock handles it as if evil were off.
 */
export function handleEvilKey(input: KeyboardSourceInput): boolean {
  if (!isEvilActive() || "browserId" in input.event) {
    return false;
  }
  const event = input.event;
  const stroke = strokeFromEvent(event);
  if (!stroke) {
    return false;
  }
  if (isPaletteOpen()) {
    return paletteKey(input, stroke);
  }
  const env = environment();
  const escapes = stroke === "ESC" || stroke === "C-g" || stroke === "C-[";
  if (env.mode === "insert" && machine.pending.length === 0) {
    if (escapes && isComposerMenuOpen()) {
      return true;
    }
    if (stroke === "C-c" && hasSelectedText()) {
      return false;
    }
  }
  const result = step(env, machine, { stroke, repeat: event.repeat });
  machine = result.state;
  apply(result.effect);
  if (result.consumed) {
    return consume(input);
  }
  // Escape outside a text box never reaches stock, whose Escape interrupts the running agent.
  return escapes && env.mode === "normal";
}

function onFocusIn(event: FocusEvent) {
  const region = regionOf(event.target);
  if (region) {
    useEvilUiStore.setState({ region });
  }
  if (isTextBox(document.activeElement)) {
    selectBox(null);
  }
  cancelPending();
  syncEvilState();
}

function onFocusOut() {
  queueMicrotask(syncEvilState);
}

function onPointerDown(event: PointerEvent) {
  const region = regionOf(event.target);
  if (region) {
    useEvilUiStore.setState({ region });
  }
  cancelPending();
}

function onWindowBlur() {
  cancelPending();
}

/** Starts listening to focus and layout changes; returns the stop function. */
export function attachEvilController(): () => void {
  attached = true;
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("blur", onWindowBlur);
  let focusedTab = focusedTabSignature();
  const unsubscribeLayout = useWorkspaceLayoutStore.subscribe(() => {
    const next = focusedTabSignature();
    if (next !== focusedTab) {
      focusedTab = next;
      cancelPending();
      syncEvilState();
    }
  });
  const unsubscribeOverlays = subscribeOverlays(() => {
    cancelPending();
    if (hasActiveOverlay()) {
      closePalette({ picked: false });
    }
    syncEvilState();
  });
  syncEvilState();
  return () => {
    attached = false;
    cancelPending();
    closePalette({ picked: false });
    selectBox(null);
    document.removeEventListener("focusin", onFocusIn);
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("blur", onWindowBlur);
    unsubscribeLayout();
    unsubscribeOverlays();
  };
}
