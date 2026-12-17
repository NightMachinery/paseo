// YPaseo fork: see YPASEO.md. Evil's four help views (`?` cheatsheet, `SPC h b` bindings,
// `SPC h k` describe key, `SPC h f` describe command) as one key capture (capture.ts): while
// one is open its own keys act (scroll with j/k, C-d/C-u, g g/G; TAB between the cheatsheet and
// the binding list; `/` to the filter; q, ESC and C-g close) and every other key is swallowed.
// Describe key first reads one whole key sequence without running it. Closing puts focus back
// where it was. The views themselves are ui/help-*.web.tsx.
import type { KeyboardInputEvent } from "@/keyboard/internal/overlays";
import { describeKeyStep, HELP_TEXT, type HelpPlace } from "../commands/help";
import { beginEvilCapture, endEvilCapture, type EvilCapture } from "./capture";
import { GLOBAL_MAP } from "../keymap/keyfile";
import { isEvilGlobalOnly, syncEvilState } from "./controller.web";
import { stackFor } from "./focus.web";
import { getEvilRuntime } from "./runtime.web";
import { showEvilFeedback, useEvilUiStore, type EvilHelpState } from "./store";
import { restoreSurfaceReturn, takeSurfaceReturn, type SurfaceReturn } from "./surface-focus.web";

export const HELP_SURFACE_ATTRIBUTE = "data-ypaseo-evil-surface";
const HELP_SURFACE = "help";
export const HELP_SCROLLER_ATTRIBUTE = "data-ypaseo-evil-help-scroll";
export const HELP_FILTER_ATTRIBUTE = "data-ypaseo-evil-help-filter";
const LINE_PX = 40;
const FEEDBACK_WHILE_READING_MS = 10 * 60 * 1000;

type HelpKey =
  | "line-down"
  | "line-up"
  | "half-down"
  | "half-up"
  | "top"
  | "bottom"
  | "switch"
  | "filter"
  | "describe"
  | "close";

/** Keys that act while the view (not its filter box) has focus. */
const VIEW_KEYS: Readonly<Record<string, HelpKey>> = {
  j: "line-down",
  k: "line-up",
  "<down>": "line-down",
  "<up>": "line-up",
  "C-n": "line-down",
  "C-p": "line-up",
  "C-e": "line-down",
  "C-y": "line-up",
  "C-d": "half-down",
  "C-u": "half-up",
  "C-f": "half-down",
  "C-b": "half-up",
  SPC: "half-down",
  "<next>": "half-down",
  "<prior>": "half-up",
  G: "bottom",
  "<home>": "top",
  "<end>": "bottom",
  TAB: "switch",
  "/": "filter",
  RET: "describe",
  q: "close",
};

/** Keys that act while the filter box has focus; the rest type into it. */
const FILTER_KEYS: Readonly<Record<string, HelpKey>> = {
  "<down>": "line-down",
  "<up>": "line-up",
  "C-n": "line-down",
  "C-p": "line-up",
  "<next>": "half-down",
  "<prior>": "half-up",
  TAB: "switch",
};

const ESCAPE_STROKES: ReadonlySet<string> = new Set(["ESC", "C-g", "C-["]);

let returnPoint: SurfaceReturn | null = null;
let pendingG = false;
/** The place the cheatsheet opened from, for the binding list TAB switches to. */
let openedFrom: HelpPlace = { contexts: [], stack: ["normal", GLOBAL_MAP] };

function surfaceElement(): HTMLElement | null {
  const found = document.querySelector(`[${HELP_SURFACE_ATTRIBUTE}="${HELP_SURFACE}"]`);
  return found instanceof HTMLElement ? found : null;
}

function scroller(): HTMLElement | null {
  const found = surfaceElement()?.querySelector(`[${HELP_SCROLLER_ATTRIBUTE}]`);
  return found instanceof HTMLElement ? found : null;
}

function filterBox(): HTMLElement | null {
  const found = surfaceElement()?.querySelector(`[${HELP_FILTER_ATTRIBUTE}]`);
  return found instanceof HTMLElement ? found : null;
}

function filterFocused(): boolean {
  const box = filterBox();
  return box !== null && document.activeElement === box;
}

function currentHelp(): EvilHelpState | null {
  return useEvilUiStore.getState().help;
}

/** The maps consulted where the keys are now, and whether that is Normal mode. With modal keys
 * off that is `:global` alone. */
function placeNow(): { place: HelpPlace; normal: boolean } {
  if (isEvilGlobalOnly()) {
    return { place: { contexts: [], stack: [GLOBAL_MAP] }, normal: false };
  }
  syncEvilState();
  const ui = useEvilUiStore.getState();
  const stack = stackFor(ui.mode, ui.region, ui.tabKind);
  const contexts = ui.mode === "normal" ? ui.contexts : [];
  return { place: { contexts, stack }, normal: ui.mode === "normal" };
}

function scrollBy(amount: "line" | "half", sign: 1 | -1): void {
  const element = scroller();
  if (!element) {
    return;
  }
  const step = amount === "line" ? LINE_PX : Math.max(LINE_PX, element.clientHeight / 2);
  element.scrollBy({ top: sign * step });
}

function scrollToEnd(end: "top" | "bottom"): void {
  const element = scroller();
  if (element) {
    element.scrollTo({ top: end === "top" ? 0 : element.scrollHeight });
  }
}

/** Focus back on the view's dialog (out of its filter box), where its keys act. */
function focusView(): void {
  const dialog = surfaceElement()?.querySelector('[role="dialog"]');
  if (dialog instanceof HTMLElement) {
    dialog.focus();
  }
}

function switchView(help: EvilHelpState): void {
  if (help.kind === "cheatsheet") {
    useEvilUiStore.setState({ help: { kind: "bindings", filter: "", place: openedFrom } });
  } else if (help.kind === "bindings") {
    useEvilUiStore.setState({ help: { kind: "cheatsheet" } });
  }
  queueMicrotask(focusView);
}

function describeFromCard(help: EvilHelpState): void {
  if (help.kind !== "describe-key" || !help.done) {
    return;
  }
  const step = describeKeyStep({
    keymap: getEvilRuntime().keymap,
    place: help.place,
    normal: help.normal,
    seq: help.strokes,
  });
  if (step.kind === "bound") {
    showDescribeCommand(step.binding.command, help.place);
  }
}

function act(key: HelpKey, help: EvilHelpState): void {
  pendingG = false;
  const actions: Record<HelpKey, () => void> = {
    "line-down": () => scrollBy("line", 1),
    "line-up": () => scrollBy("line", -1),
    "half-down": () => scrollBy("half", 1),
    "half-up": () => scrollBy("half", -1),
    top: () => scrollToEnd("top"),
    bottom: () => scrollToEnd("bottom"),
    switch: () => switchView(help),
    filter: () => filterBox()?.focus(),
    describe: () => describeFromCard(help),
    close: () => closeHelp("dismissed"),
  };
  actions[key]();
}

function onEscape(): void {
  pendingG = false;
  if (filterFocused()) {
    focusView();
    return;
  }
  closeHelp("dismissed");
}

/** The status line's echo while describe key reads: the strokes so far as data (feedback.strokes,
 * for keycaps), and as words in the text. */
function echoReading(strokes: readonly string[]): void {
  const keys = { before: HELP_TEXT.readingPrefix, strokes, after: `(${HELP_TEXT.readingHint})` };
  const text = [keys.before, ...strokes, keys.after].join(" ");
  showEvilFeedback(text, FEEDBACK_WHILE_READING_MS, keys);
}

function clearReadingEcho(): void {
  useEvilUiStore.setState({ feedback: null });
}

/** Describe key's reading phase: one stroke more of the sequence, or DEL to take one back. */
function readStroke(help: EvilHelpState & { kind: "describe-key" }, stroke: string): void {
  if (stroke === "DEL" && help.strokes.length > 0) {
    const strokes = help.strokes.slice(0, -1);
    useEvilUiStore.setState({ help: { ...help, strokes } });
    echoReading(strokes);
    return;
  }
  const strokes = [...help.strokes, stroke];
  const step = describeKeyStep({
    keymap: getEvilRuntime().keymap,
    place: help.place,
    normal: help.normal,
    seq: strokes,
  });
  const done = step.kind !== "more";
  useEvilUiStore.setState({ help: { ...help, strokes, done } });
  if (done) {
    clearReadingEcho();
    useEvilUiStore.setState({ captureBadge: HELP_CAPTURE.badge });
    queueMicrotask(focusView);
  } else {
    echoReading(strokes);
  }
}

function onViewKey(help: EvilHelpState, stroke: string, event: KeyboardInputEvent): boolean {
  if (filterFocused()) {
    const key = FILTER_KEYS[stroke];
    if (key) {
      act(key, help);
      return true;
    }
    return event.altKey;
  }
  if (pendingG && stroke === "g") {
    pendingG = false;
    scrollToEnd("top");
    return true;
  }
  if (stroke === "g") {
    pendingG = true;
    return true;
  }
  const key = VIEW_KEYS[stroke];
  if (key) {
    act(key, help);
  } else {
    pendingG = false;
  }
  return true;
}

function isReadingKey(help: EvilHelpState | null): boolean {
  return help?.kind === "describe-key" && !help.done;
}

const HELP_CAPTURE: EvilCapture = {
  /** KEY? while describe key reads a sequence, HELP otherwise. */
  get badge() {
    return isReadingKey(currentHelp()) ? "KEY?" : "HELP";
  },
  survivesBlur: true,
  onKey(stroke: string, event: KeyboardInputEvent): boolean {
    const help = currentHelp();
    if (!help) {
      return false;
    }
    if (ESCAPE_STROKES.has(stroke)) {
      onEscape();
      return true;
    }
    if (help.kind === "describe-key" && !help.done) {
      readStroke(help, stroke);
      return true;
    }
    return onViewKey(help, stroke, event);
  },
  onCancel() {
    closeHelp("cancelled");
  },
  contains(target) {
    const surface = surfaceElement();
    return target instanceof Node && surface !== null && surface.contains(target);
  },
};

function openHelp(help: EvilHelpState, returnTo: SurfaceReturn | null): void {
  const active = currentHelp() !== null;
  returnPoint = active ? returnPoint : (returnTo ?? takeSurfaceReturn());
  pendingG = false;
  useEvilUiStore.setState({ help });
  beginEvilCapture(HELP_CAPTURE);
}

/** `?`: the curated cheatsheet. */
export function openCheatsheet(): void {
  openedFrom = placeNow().place;
  openHelp({ kind: "cheatsheet" }, null);
}

/** `SPC h b`: every binding, the maps consulted here first. */
export function openBindings(): void {
  const { place } = placeNow();
  openedFrom = place;
  openHelp({ kind: "bindings", filter: "", place }, null);
}

/** `SPC h k`: read one key sequence, then describe what it runs here. */
export function openDescribeKey(): void {
  const { place, normal } = placeNow();
  openHelp({ kind: "describe-key", strokes: [], done: false, place, normal }, null);
  echoReading([]);
}

function showDescribeCommand(command: string, place: HelpPlace): void {
  useEvilUiStore.setState({ help: { kind: "describe-command", command, place } });
  queueMicrotask(focusView);
}

/** The card of SPC h f, after its picker. returnTo: where focus was before the picker opened. */
export function openDescribeCommand(input: {
  command: string;
  returnTo: SurfaceReturn | null;
}): void {
  const { place } = placeNow();
  openHelp({ kind: "describe-command", command: input.command, place }, input.returnTo);
}

/** The binding list's filter text changed. */
export function setHelpFilter(filter: string): void {
  const help = currentHelp();
  if (help?.kind === "bindings") {
    useEvilUiStore.setState({ help: { ...help, filter } });
  }
}

/** Describe key's card asks for the command's own card. */
export function describeCommandOfKey(): void {
  const help = currentHelp();
  if (help) {
    describeFromCard(help);
  }
}

/**
 * Closes the open help view. dismissed (q, ESC, C-g, a click outside): focus goes back to where it
 * was; cancelled (focus, route or an overlay moved on): focus stays where it went.
 */
export function closeHelp(how: "dismissed" | "cancelled"): void {
  endEvilCapture(HELP_CAPTURE);
  if (!currentHelp()) {
    return;
  }
  const surface = surfaceElement();
  const point = returnPoint;
  returnPoint = null;
  pendingG = false;
  if (useEvilUiStore.getState().feedback?.text.startsWith(HELP_TEXT.readingPrefix)) {
    clearReadingEcho();
  }
  useEvilUiStore.setState({ help: null });
  if (point && how === "dismissed") {
    restoreSurfaceReturn({ point, picked: false, surface });
  }
  queueMicrotask(syncEvilState);
}
