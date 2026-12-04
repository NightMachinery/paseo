// YPaseo fork: see YPASEO.md. Link hints (Avy): `f` and `SPC j` click a visible target, `F`
// opens its context menu, `y f` copies its text. Targets are what a mouse could click right now:
// visible, enabled, not covered, inside the viewport, and inside the open stock dialog or menu
// when one is open. Labels come from hint-labels.ts; the tags are ui/hints.web.tsx. While hints are open
// they are a key capture (engine/capture.ts) with the HINTS badge.

import { hasActiveOverlay } from "@/keyboard";
import { copyToClipboard } from "@/utils/copy-to-clipboard";
import { beginEvilCapture, endEvilCapture, type EvilCapture } from "../engine/capture";
import { isTextBox, isVisible, regionElement } from "../engine/focus.web";
import { useEvilNavStore } from "../engine/nav-store";
import { showEvilFeedback, useEvilUiStore } from "../engine/store";
import { hintLabels, hintOrder, hintStep, type HintCandidate, type HintPoint } from "./hint-labels";
import { openContextMenuAt } from "./list-adapters.web";
import type { EvilCommandDefinition } from "./registry";

export type HintAction = "click" | "menu" | "copy";

const CLICKABLE = [
  "button",
  "a[href]",
  "input:not([type=hidden])",
  "textarea",
  "select",
  "[contenteditable=true]",
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="tab"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="radio"]',
  '[role="option"]',
  '[data-menu-item="true"]',
  "[data-combobox-option-index]",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/** Evil's own surfaces never get hints. */
const EVIL_SURFACE = '[class^="ev-"], [class*=" ev-"], [data-testid^="ypaseo-evil-"]';

const OVERLAY_ROOT = '[data-menu-surface="true"], [role="dialog"], [aria-modal="true"]';

export const HINT_TEXT = {
  none: "Nothing to click here",
  gone: "That target is gone",
  noText: "Nothing to copy there",
  miss: (tried: string) => `No hint ${tried}`,
  copied: (text: string) => `Copied “${text.length > 40 ? `${text.slice(0, 39)}…` : text}”`,
} as const;

/** The open stock dialog or menu on top, when one is open: hints stay inside it. */
export function topOverlayElement(): HTMLElement | null {
  if (!hasActiveOverlay()) {
    return null;
  }
  const open = [...document.querySelectorAll<HTMLElement>(OVERLAY_ROOT)].filter(
    (element) => isVisible(element) && !element.closest(EVIL_SURFACE),
  );
  return open.at(-1) ?? null;
}

interface VisiblePart {
  rect: DOMRect;
  centre: HintPoint;
}

function visiblePart(element: HTMLElement): VisiblePart | null {
  const rect = element.getBoundingClientRect();
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(window.innerWidth, rect.right);
  const bottom = Math.min(window.innerHeight, rect.bottom);
  if (rect.width <= 0 || rect.height <= 0 || right <= left || bottom <= top) {
    return null;
  }
  return { rect, centre: { x: (left + right) / 2, y: (top + bottom) / 2 } };
}

function isDisabled(element: HTMLElement): boolean {
  return (
    element.matches(":disabled") ||
    element.getAttribute("aria-disabled") === "true" ||
    element.getAttribute("data-menu-disabled") === "true"
  );
}

/** Whether a mouse at the centre would hit the element (not covered, not scrolled away). */
function isHittable(element: HTMLElement, centre: HintPoint): boolean {
  const top = document.elementFromPoint(centre.x, centre.y);
  return top !== null && (top === element || element.contains(top) || top.contains(element));
}

/** Whether the element is a live, visible, enabled, uncovered target now. */
export function isHintTarget(element: HTMLElement): boolean {
  if (!element.isConnected || !isVisible(element) || isDisabled(element)) {
    return false;
  }
  if (element.closest(EVIL_SURFACE) || element.closest('[aria-hidden="true"]')) {
    return false;
  }
  const part = visiblePart(element);
  return part !== null && isHittable(element, part.centre);
}

function sameBox(a: DOMRect, b: DOMRect): boolean {
  return (
    Math.abs(a.left - b.left) < 2 &&
    Math.abs(a.top - b.top) < 2 &&
    Math.abs(a.width - b.width) < 2 &&
    Math.abs(a.height - b.height) < 2
  );
}

/** The targets, one per clickable thing: a wrapper and the button filling it count once (the
 * inner one, which owns the handler). */
export function collectHintTargets(root: ParentNode): HTMLElement[] {
  const found = [...root.querySelectorAll<HTMLElement>(CLICKABLE)].filter(isHintTarget);
  return found.filter((element) => {
    const rect = element.getBoundingClientRect();
    return !found.some(
      (other) =>
        other !== element &&
        element.contains(other) &&
        sameBox(rect, other.getBoundingClientRect()),
    );
  });
}

function anchorPoint(scope: HTMLElement | null): HintPoint {
  const active = document.activeElement;
  const from =
    active instanceof HTMLElement && active !== document.body && isVisible(active) ? active : scope;
  if (!from) {
    return { x: 0, y: 0 };
  }
  const rect = from.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + Math.min(rect.height / 2, 40) };
}

interface OpenHint {
  label: string;
  element: HTMLElement;
}

let open: OpenHint[] = [];
let action: HintAction = "click";
/** The open menu or dialog being labelled, if any. */
let hintedOverlay: HTMLElement | null = null;

function closeHints(): void {
  open = [];
  hintedOverlay = null;
  useEvilNavStore.setState({ hints: null });
}

async function copyText(element: HTMLElement): Promise<void> {
  const text = (
    element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      ? element.value
      : element.innerText ||
        element.getAttribute("aria-label") ||
        element.getAttribute("title") ||
        ""
  )
    .replaceAll(/\s+/g, " ")
    .trim();
  if (!text) {
    showEvilFeedback(HINT_TEXT.noText);
    return;
  }
  await copyToClipboard(text);
  showEvilFeedback(HINT_TEXT.copied(text));
}

/** isTextBox without its type predicate, so a false answer keeps the element's type. */
export function takesText(element: HTMLElement): boolean {
  return isTextBox(element);
}

/** Acts on a picked target, after checking it is still there and visible. */
export function activateHint(element: HTMLElement, kind: HintAction): void {
  if (!element.isConnected || !isVisible(element)) {
    showEvilFeedback(HINT_TEXT.gone);
    return;
  }
  if (kind === "copy") {
    void copyText(element);
    return;
  }
  if (kind === "menu") {
    openContextMenuAt(element);
    return;
  }
  if (takesText(element)) {
    element.focus();
    return;
  }
  element.focus({ preventScroll: true });
  element.click();
}

const HINTS_CAPTURE: EvilCapture = {
  badge: "HINTS",
  onKey(stroke) {
    const hints = useEvilNavStore.getState().hints;
    if (!hints) {
      endEvilCapture(HINTS_CAPTURE);
      return true;
    }
    const step = hintStep({
      labels: open.map((hint) => hint.label),
      typed: hints.typed,
      stroke,
    });
    if (step.kind === "cancel") {
      endEvilCapture(HINTS_CAPTURE);
      closeHints();
    } else if (step.kind === "narrow") {
      useEvilNavStore.setState({ hints: { ...hints, typed: step.typed } });
    } else if (step.kind === "miss") {
      showEvilFeedback(HINT_TEXT.miss(step.tried));
    } else if (step.kind === "pick") {
      const picked = open.find((hint) => hint.label === step.label);
      const kind = action;
      endEvilCapture(HINTS_CAPTURE);
      closeHints();
      if (picked) {
        activateHint(picked.element, kind);
      }
    }
    return true;
  },
  onCancel: closeHints,
  // A menu focuses its first item a frame after it opens; that focus move must not close the
  // hints drawn over it. A click on an item closes the menu, which cancels the hints anyway.
  contains: (target) => target instanceof Node && (hintedOverlay?.contains(target) ?? false),
};

/** Labels every target on screen (inside the open dialog, if any). False when there is none. */
export function startHints(kind: HintAction): boolean {
  const overlay = topOverlayElement();
  const scope = overlay ?? regionElement(useEvilUiStore.getState().region);
  const targets = collectHintTargets(overlay ?? document.body);
  if (targets.length === 0) {
    showEvilFeedback(HINT_TEXT.none);
    return true;
  }
  const candidates: HintCandidate[] = targets.map((element) => ({
    centre: visiblePart(element)?.centre ?? { x: 0, y: 0 },
    preferred: scope?.contains(element) ?? false,
  }));
  const order = hintOrder(candidates, anchorPoint(scope));
  const labels = hintLabels(targets.length);
  open = order.map((targetIndex, rank) => ({ label: labels[rank], element: targets[targetIndex] }));
  action = kind;
  hintedOverlay = overlay;
  const marks = open.map((hint) => {
    const rect = hint.element.getBoundingClientRect();
    return {
      label: hint.label,
      x: Math.min(Math.max(0, rect.left), window.innerWidth - 24),
      y: Math.min(Math.max(0, rect.top), window.innerHeight - 18),
    };
  });
  beginEvilCapture(HINTS_CAPTURE);
  useEvilNavStore.setState({ hints: { typed: "", marks } });
  return true;
}

export const HINT_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "hints",
    label: "Click something by its hint",
    aliases: ["avy", "link hints", "jump", "click"],
    run: () => startHints("click"),
  },
  {
    id: "hints-menu",
    label: "Open something's context menu by its hint",
    aliases: ["avy", "right click", "menu"],
    run: () => startHints("menu"),
  },
  {
    id: "yank-hint",
    label: "Copy something's text by its hint",
    aliases: ["avy", "copy text"],
    run: () => startHints("copy"),
  },
];
