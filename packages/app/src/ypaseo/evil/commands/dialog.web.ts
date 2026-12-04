// YPaseo fork: see YPASEO.md. Keys for a stock dialog, sheet, menu or picker that passed a key on
// (the `:dialog` map): j/k and C-n/C-p move, g g and G go to the ends, RET activates, q closes,
// and `:`, M-x and `?` open M-x or the cheatsheet: above a sheet that holds what the user typed
// (its input is never discarded), or after closing a menu, picker or untouched sheet.
// Stock comboboxes move their own highlight on the arrow keys, so evil sends them those keys;
// menus and modal sheets get real focus moved over their items or focusable elements. Escape and the
// keys the overlay handles itself never reach evil (stock overlays have first refusal).

import { isStockDialogOpen, isVisible, stockDialogElement } from "../engine/focus.web";
import { openCheatsheet } from "../engine/help.web";
import { openPalette } from "../engine/palette.web";
import { showEvilFeedback } from "../engine/store";
import { takesText, topOverlayElement } from "./hints.web";
import type { EvilCommandDefinition } from "./registry";

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type=hidden])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[role="button"]:not([aria-disabled="true"])',
  '[role="radio"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="tab"]',
  '[tabindex]:not([tabindex="-1"])',
].join(",");

type DialogKind = "menu" | "picker" | "sheet";

function kindOf(root: HTMLElement): DialogKind {
  if (root.matches('[data-menu-surface="true"]') || root.querySelector('[data-menu-item="true"]')) {
    return "menu";
  }
  return root.querySelector("[data-combobox-option-index]") ? "picker" : "sheet";
}

/** Sends a key to the focused element the way a key press would, for the open overlay. */
export function sendKey(key: string): void {
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }),
  );
}

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) => isVisible(element) && element.getAttribute("aria-hidden") !== "true",
  );
}

type FocusMove = "next" | "previous" | "first" | "last";

const ARROW_KEYS: Readonly<Record<FocusMove, string>> = {
  next: "ArrowDown",
  previous: "ArrowUp",
  first: "Home",
  last: "End",
};

const MENU_ITEM = '[data-menu-item="true"]:not([data-menu-disabled="true"])';

/** The elements j/k walk: a menu's enabled items, or a sheet's focusable elements. */
function stops(root: HTMLElement, kind: DialogKind): HTMLElement[] {
  if (kind === "menu") {
    return [...root.querySelectorAll<HTMLElement>(MENU_ITEM)].filter(isVisible);
  }
  return focusables(root);
}

/** Moves real focus. A menu's items are focused directly rather than through its arrow keys,
 * because the menu focuses its first item one frame after it opens and arrows sent before then
 * land outside it. */
function moveFocus(move: FocusMove, count: number): boolean {
  const root = topOverlayElement();
  if (!root) {
    return false;
  }
  const kind = kindOf(root);
  if (kind === "picker") {
    const times = move === "first" || move === "last" ? 1 : count;
    for (let step = 0; step < times; step += 1) {
      sendKey(ARROW_KEYS[move]);
    }
    return true;
  }
  const elements = stops(root, kind);
  if (elements.length === 0) {
    return false;
  }
  const at = elements.findIndex((element) => element === document.activeElement);
  let next = 0;
  if (move === "last") next = elements.length - 1;
  else if (move === "next") next = at < 0 ? 0 : Math.min(elements.length - 1, at + count);
  else if (move === "previous") next = at < 0 ? elements.length - 1 : Math.max(0, at - count);
  const element = elements[next];
  element.focus();
  element.scrollIntoView({ block: "nearest" });
  return true;
}

/** RET: presses the focused element of the dialog (a focused text box keeps its own Enter). */
function activate(): boolean {
  const root = topOverlayElement();
  const active = document.activeElement;
  if (!root || !(active instanceof HTMLElement) || !root.contains(active) || takesText(active)) {
    return false;
  }
  if (kindOf(root) === "picker") {
    sendKey("Enter");
    return true;
  }
  active.click();
  return true;
}

/** q: the overlay's own Escape, which every stock dialog, sheet, menu and picker handles. */
function close(): boolean {
  if (!topOverlayElement()) {
    return false;
  }
  sendKey("Escape");
  return true;
}

/** Frames to wait for a stock overlay to close, and how often to send it Escape again (a
 * submenu closes one level per Escape). */
const CLOSE_FRAMES = 30;
const ESCAPE_EVERY = 3;

export const DIALOG_TEXT = { stuck: "The dialog did not close" } as const;

const TEXT_FIELD =
  'input:not([type]), input[type="text"], input[type="search"], input[type="url"], input[type="email"], input[type="number"], input[type="password"], textarea, [contenteditable="true"]';

/**
 * Whether a stock sheet holds what the user typed or changed: a text field with content, or a
 * native checkbox, radio or select moved off its default. Menus and pickers hold only a filter.
 */
export function holdsInput(root: HTMLElement): boolean {
  if (kindOf(root) !== "sheet") {
    return false;
  }
  for (const element of root.querySelectorAll<HTMLElement>(`${TEXT_FIELD}, input, select`)) {
    if (element instanceof HTMLInputElement) {
      if (element.type === "checkbox" || element.type === "radio") {
        if (element.checked !== element.defaultChecked) return true;
      } else if (element.matches(TEXT_FIELD) && element.value !== "") {
        return true;
      }
    } else if (element instanceof HTMLTextAreaElement && element.value !== "") {
      return true;
    } else if (element instanceof HTMLSelectElement) {
      if ([...element.options].some((o) => o.selected !== o.defaultSelected)) return true;
    } else if (element.isContentEditable && (element.textContent ?? "").trim() !== "") {
      return true;
    }
  }
  return false;
}

/**
 * Opens evil's surface (M-x, the cheatsheet) from a stock overlay. A sheet holding the user's
 * input stays open under it: evil's capture sits on top of the overlay stack, where the sheet's
 * focus trap stands down (engine/capture-overlay.web.ts), and closing the surface returns focus to
 * the field. A menu, picker or untouched sheet is closed first with its own Escape, so the command
 * picked acts on the page rather than under a menu left open.
 */
export function openFromStockDialog(open: () => void): boolean {
  const dialog = stockDialogElement();
  if (!dialog || holdsInput(dialog)) {
    open();
    return true;
  }
  return afterClosing(open);
}

/** Closes the stock overlay with its own Escape, then opens evil's surface once none is left. */
function afterClosing(open: () => void): boolean {
  if (!isStockDialogOpen()) {
    open();
    return true;
  }
  sendKey("Escape");
  let frames = 0;
  const wait = () => {
    if (!isStockDialogOpen()) {
      open();
      return;
    }
    frames += 1;
    if (frames >= CLOSE_FRAMES) {
      showEvilFeedback(DIALOG_TEXT.stuck);
      return;
    }
    if (frames % ESCAPE_EVERY === 0) {
      sendKey("Escape");
    }
    requestAnimationFrame(wait);
  };
  requestAnimationFrame(wait);
  return true;
}

const NEED = "an open dialog, menu or picker";

function dialogCommand(
  id: string,
  label: string,
  run: (count: number) => boolean,
  repeatable = false,
): EvilCommandDefinition {
  return { id, label, when: isStockDialogOpen, need: NEED, repeatable, run };
}

export const DIALOG_COMMANDS: readonly EvilCommandDefinition[] = [
  dialogCommand("focus-next", "Next item in the dialog", (n) => moveFocus("next", n), true),
  dialogCommand("focus-prev", "Previous item in the dialog", (n) => moveFocus("previous", n), true),
  dialogCommand("focus-first", "First item in the dialog", () => moveFocus("first", 1)),
  dialogCommand("focus-last", "Last item in the dialog", () => moveFocus("last", 1)),
  dialogCommand("focus-activate", "Press the focused item", activate),
  dialogCommand("dialog-close", "Close the dialog", close),
  {
    id: "dialog-m-x",
    label: "Run a command by name, from a dialog",
    aliases: ["palette", "M-x"],
    palette: false,
    repeatable: true,
    run: (count) =>
      openFromStockDialog(() => openPalette({ purpose: "run", count: count > 1 ? count : null })),
  },
  {
    id: "dialog-cheatsheet",
    label: "The keyboard cheatsheet, from a dialog",
    aliases: ["help", "keys"],
    palette: false,
    run: () => openFromStockDialog(openCheatsheet),
  },
];
