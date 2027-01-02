// YPaseo fork: see YPASEO.md. Link hints (Avy): `f` and `SPC j` click a visible target, `F` does
// what holding it does (heldAction), `y f` copies its text. Targets are what a mouse could click
// right now: visible, enabled, not covered, inside the viewport (hint-visibility.ts has the exact
// rule), and inside the open stock dialog or menu when one is open (hintScope). The focused region's
// targets get the shorter labels.
// Labels come from hint-labels.ts; the tags are ui/hints.web.tsx. While hints are open they are a
// key capture (engine/capture.ts) with the HINTS badge. `hints-diagnose` copies what was considered
// and why, for a report from the installed app.

import { copyToClipboard } from "@/utils/copy-to-clipboard";
import { beginEvilCapture, endEvilCapture, type EvilCapture } from "../engine/capture";
import { isTextBox, isVisible, regionElement, stockDialogElement } from "../engine/focus.web";
import { noteInsertAsked } from "../engine/keep-normal.web";
import { useEvilNavStore, type EvilHintMark } from "../engine/nav-store";
import { promptEditorText } from "../engine/normal-paste.web";
import { showEvilFeedback, useEvilUiStore } from "../engine/store";
import { hintLabels, hintOrder, hintStep, type HintCandidate, type HintPoint } from "./hint-labels";
import {
  firstHintHit,
  hintVisiblePart,
  type HintLayer,
  type HintMiss,
  type HintRect,
} from "./hint-visibility";
import { openContextMenuAt } from "./list-adapters.web";
import type { EvilCommandDefinition } from "./registry";
import { hintFamily, type HintAction, type HintFamily } from "./hint-family";
import { measureHintTags } from "../ui/hint-tags.web";
import type { HintTagPlace } from "../ui/hint-placement";
export type { HintAction } from "./hint-family";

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
  '[data-testid="gloss-translation"][data-ypaseo-hint]', // open, it is text that a press covers
].join(",");

/** Evil's own surfaces never get hints. */
const EVIL_SURFACE = '[class^="ev-"], [class*=" ev-"], [data-testid^="ypaseo-evil-"]';

export const HINT_TEXT = {
  none: "Nothing to click here",
  gone: "That target is gone",
  noText: "Nothing to copy there",
  miss: (tried: string) => `No hint ${tried}`,
  copied: (text: string) => `Copied “${text.length > 40 ? `${text.slice(0, 39)}…` : text}”`,
  diagnosed: (candidates: number, hinted: number) =>
    `Copied hint diagnostics: ${candidates} candidates, ${hinted} hinted`,
} as const;

/** The open stock dialog or menu on top, when one is open: hints stay inside it. */
export function topOverlayElement(): HTMLElement | null {
  return stockDialogElement();
}

/**
 * Never hinted. The chat outline's rail draws one tick per prompt along the transcript's edge;
 * on a long chat that is hundreds of tags on a strip the eye reads as one line, and every other
 * label grows to three letters. `J` and `K` step through the prompts instead. The resize handles
 * (sidebar, explorer, split panes) are dragged, not pressed; the sidebar's sits on its right edge,
 * so its tag landed at the top beside the main header's sidebar button and read as that button's.
 */
const HINT_SKIP = '[data-testid="chat-outline-rail"], [data-testid$="resize-handle"]';

/** A word of a word card (ypaseo/speech), or a part of one. */
const WORD = '[data-testid="gloss-word"], [data-testid="gloss-piece"]';
/** The box around a word cut into parts, which are the buttons. */
const WORD_FRAME = '[data-testid="gloss-word"][role="group"]';
/** Covered text is nothing to copy. */
const COVERED =
  '[data-testid^="gloss-"][data-ypaseo-covered], [data-testid="gloss-translation"][role="button"]';
/** What the next message can ask about: a whole word, a play link, the grammar of a sentence. */
export const ASKABLE =
  '[data-testid="gloss-word"]:not([data-ypaseo-covered]), [data-testid="say-link-button"], [data-testid="gloss-grammar"]';
const ON_CARD = '[data-testid="gloss-card"] *, [data-testid="exercise-card"] *';

/** Holding something marks it if it can be asked about, and opens the menu of anything else. */
function heldAction(element: HTMLElement, kind: HintAction): HintAction {
  return kind === "menu" && element.matches(ASKABLE) ? "mark" : kind;
}

/** What each action leaves out on a card. Nothing else there reacts to being held. */
function skippedOnCard(element: HTMLElement, kind: HintAction): boolean {
  if (kind === "menu") return element.matches(ON_CARD) && !element.matches(ASKABLE);
  return element.matches(kind === "copy" ? `${WORD_FRAME}, ${COVERED}` : WORD_FRAME);
}

/** Where hints look, and what they leave out. */
export interface HintScope {
  /** What is searched for targets. */
  root: HTMLElement;
  /** The open stock dialog or menu being labelled, if any. */
  overlay: HTMLElement | null;
  /** Targets in here get the shorter labels. */
  preferred: HTMLElement | null;
  /** A target inside root that hints still leave out. */
  skip: (element: HTMLElement) => boolean;
  /** What counts as a target, if not everything that can be clicked. */
  targets?: string;
  /** Said when there is none. */
  none?: string;
  /** Says where the hints looked, for the diagnostics copy. */
  name: string;
}

/**
 * The open dialog or menu when there is one. Else the whole window, the sidebar and the explorer's
 * lists included; targets in the focused region get the shorter labels. Only HINT_SKIP (the chat
 * outline rail, resize handles) and what is not on screen are left out.
 */
export function hintScope(kind: HintAction = "click"): HintScope {
  const overlay = topOverlayElement();
  if (overlay) {
    return { root: overlay, overlay, preferred: overlay, skip: () => false, name: "dialog" };
  }
  const region = useEvilUiStore.getState().region;
  return {
    root: document.body,
    overlay: null,
    preferred: regionElement(region),
    skip: (element) => skippedOnCard(element, kind),
    targets: kind === "menu" ? `${CLICKABLE}, ${ASKABLE}` : undefined,
    name: region,
  };
}

function isDisabled(element: HTMLElement): boolean {
  return (
    element.matches(":disabled") ||
    element.getAttribute("aria-disabled") === "true" ||
    element.getAttribute("data-menu-disabled") === "true"
  );
}

/** Reads an element's rectangle and the styles the visibility rule needs, once per element. */
function layerReader(): (element: Element) => HintLayer {
  const cache = new Map<Element, HintLayer>();
  return (element) => {
    let found = cache.get(element);
    if (!found) {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      found = {
        rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
        opacity: style.opacity,
        visibility: style.visibility,
        clips:
          style.display !== "contents" &&
          (style.overflowX !== "visible" || style.overflowY !== "visible"),
      };
      cache.set(element, found);
    }
    return found;
  };
}

function viewportRect(): HintRect {
  return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
}

/** Whether the topmost element at the point is the target or inside it. */
function hitsTarget(element: HTMLElement, point: HintPoint): boolean {
  const top = document.elementFromPoint(point.x, point.y);
  return top !== null && (top === element || element.contains(top));
}

type HintVerdict =
  | { ok: true; box: HintRect; centre: HintPoint }
  | { ok: false; miss: HintMiss | "disabled" | "evil" };

/** Whether the element is a live, visible, enabled, uncovered target now, and where. */
function hintVerdict(element: HTMLElement, read: (element: Element) => HintLayer): HintVerdict {
  if (!element.isConnected || !isVisible(element)) {
    return { ok: false, miss: "zero-size" };
  }
  if (isDisabled(element)) {
    return { ok: false, miss: "disabled" };
  }
  if (element.closest(EVIL_SURFACE)) {
    return { ok: false, miss: "evil" };
  }
  if (element.closest('[aria-hidden="true"]')) {
    return { ok: false, miss: "hidden" };
  }
  const ancestors: HintLayer[] = [];
  for (let up = element.parentElement; up && up !== document.documentElement; ) {
    ancestors.push(read(up));
    up = up.parentElement;
  }
  const part = hintVisiblePart({ target: read(element), ancestors, viewport: viewportRect() });
  if (!part.ok) {
    return part;
  }
  const hit = firstHintHit(part.box, (point) => hitsTarget(element, point));
  return hit ? { ok: true, box: part.box, centre: hit } : { ok: false, miss: "covered" };
}

/** Whether the element is a live, visible, enabled, uncovered target now. */
export function isHintTarget(element: HTMLElement): boolean {
  return hintVerdict(element, layerReader()).ok;
}

function sameBox(a: HintRect, b: HintRect): boolean {
  return (
    Math.abs(a.left - b.left) < 2 &&
    Math.abs(a.top - b.top) < 2 &&
    Math.abs(a.right - a.left - (b.right - b.left)) < 2 &&
    Math.abs(a.bottom - a.top - (b.bottom - b.top)) < 2
  );
}

interface HintTarget {
  element: HTMLElement;
  centre: HintPoint;
}

/** The targets in a scope, one per clickable thing: a wrapper and the button filling it count once
 * (the inner one, which owns the handler). */
export function collectHintTargets(scope: HintScope, read = layerReader()): HintTarget[] {
  const found: HintTarget[] = [];
  for (const element of scope.root.querySelectorAll<HTMLElement>(scope.targets ?? CLICKABLE)) {
    if (scope.skip(element) || element.closest(HINT_SKIP)) continue;
    const verdict = hintVerdict(element, read);
    if (verdict.ok) found.push({ element, centre: verdict.centre });
  }
  return found.filter(({ element }) => {
    const rect = read(element).rect;
    return !found.some(
      ({ element: other }) =>
        other !== element && element.contains(other) && sameBox(rect, read(other).rect),
    );
  });
}

/** One candidate as the diagnostics copy lists it. */
interface HintDiagnostic {
  tag: string;
  role: string | null;
  testId: string | null;
  text: string;
  rect: HintRect;
  hinted: boolean;
  label: string | null;
  family: HintFamily | null;
  place: HintTagPlace | null;
  /** Why not, when it is not hinted. */
  miss: string | null;
  /** The element the hit test returns at the centre of the candidate's visible rectangle. */
  hit: string | null;
}

function describeElement(element: Element | null): string | null {
  if (!element) return null;
  const testId = element.getAttribute("data-testid");
  const role = element.getAttribute("role");
  return `${element.tagName.toLowerCase()}${testId ? `[data-testid="${testId}"]` : ""}${role ? `[role="${role}"]` : ""}`;
}

function textStart(element: HTMLElement): string {
  const text =
    element.innerText || element.getAttribute("aria-label") || element.getAttribute("title") || "";
  return text.replaceAll(/\s+/g, " ").trim().slice(0, 40);
}

/** Every candidate where hints look now, hinted or not, with the reason and the hit test. */
export function hintDiagnostics(): {
  scope: string;
  viewport: HintRect;
  candidates: HintDiagnostic[];
  fallbacks: Record<"plain" | "text" | "icon", number>;
} {
  const scope = hintScope();
  const read = layerReader();
  const marks = makeMarks(scope, collectHintTargets(scope, read), "click", read);
  const { places } = measureHintTags(marks, scope.overlay, read);
  const hinted = new Map(
    marks.map((mark, i) => [
      mark.element,
      { label: mark.label, family: mark.family, place: places[i] },
    ]),
  );
  const fallbacks = { plain: 0, text: 0, icon: 0 };
  for (const place of places) if (place?.fallback) fallbacks[place.fallback]++;
  const candidates = [...scope.root.querySelectorAll<HTMLElement>(CLICKABLE)].flatMap((element) => {
    if (!isVisible(element)) return [];
    const { rect } = read(element);
    const viewport = viewportRect();
    const x = (Math.max(rect.left, 0) + Math.min(rect.right, viewport.right)) / 2;
    const y = (Math.max(rect.top, 0) + Math.min(rect.bottom, viewport.bottom)) / 2;
    const skipped = scope.skip(element) || element.closest(HINT_SKIP) !== null;
    let miss: string | null = "skipped";
    if (!skipped) {
      const verdict = hintVerdict(element, read);
      miss = verdict.ok ? null : verdict.miss;
    }
    return [
      {
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute("role"),
        testId: element.getAttribute("data-testid"),
        text: textStart(element),
        rect: {
          left: Math.round(rect.left),
          top: Math.round(rect.top),
          right: Math.round(rect.right),
          bottom: Math.round(rect.bottom),
        },
        hinted: hinted.has(element),
        label: hinted.get(element)?.label ?? null,
        family: hinted.get(element)?.family ?? null,
        place: hinted.get(element)?.place ?? null,
        miss: miss ?? (hinted.has(element) ? null : "inside-another-target"),
        hit: describeElement(document.elementFromPoint(x, y)),
      },
    ];
  });
  return { scope: scope.name, viewport: viewportRect(), candidates, fallbacks };
}

async function copyHintDiagnostics(): Promise<void> {
  const report = hintDiagnostics();
  await copyToClipboard(JSON.stringify(report, null, 2));
  const shown = report.candidates.filter((candidate) => candidate.hinted).length;
  showEvilFeedback(HINT_TEXT.diagnosed(report.candidates.length, shown));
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

let action: HintAction = "click";
/** The open menu or dialog being labelled, if any. */
let hintedOverlay: HTMLElement | null = null;

function closeHints(): void {
  hintedOverlay = null;
  useEvilNavStore.setState({ hints: null });
}

async function copyText(element: HTMLElement): Promise<void> {
  // The box of a word also holds its pronunciation and its meaning.
  const word = element.matches(WORD) ? element.firstElementChild?.textContent : null;
  const text = (
    element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      ? element.value
      : word ||
        promptEditorText(element) ||
        element.innerText ||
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

/** What a mark for the next message looks like in the composer. It opens nothing. */
const MARK_PILL = '[data-testid="word-question-pill"]';
/** What Shift can press several of in a row: the words, their parts and what plays or opens them. */
const CARD_PART =
  '[data-testid^="gloss-"], [data-testid="say-link-button"], [data-testid="exercise-chip"]';

/** Whether Shift on the last letter keeps the letters for another one. */
function takesSeveral(element: HTMLElement, kind: HintAction): boolean {
  return heldAction(element, kind) === "mark" || (kind === "click" && element.matches(CARD_PART));
}

/** Marks a word, a play link or a sentence's grammar for the next message, or takes the mark back. */
export function askAbout(element: HTMLElement): void {
  const metaKey = !element.matches('[data-testid="gloss-grammar"]');
  element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey }));
}

/**
 * Acts on a picked target, after checking it is still there and visible. With `stay` the focus stays
 * where it is, because moving it closes the hints.
 */
export function activateHint(element: HTMLElement, kind: HintAction, stay = false): void {
  if (!element.isConnected || !isVisible(element)) {
    showEvilFeedback(HINT_TEXT.gone);
    return;
  }
  const does = heldAction(element, kind);
  if (does === "copy") {
    void copyText(element);
    return;
  }
  if (does === "menu") {
    openContextMenuAt(element);
    return;
  }
  if (does === "mark") {
    askAbout(element);
    return;
  }
  if (takesText(element)) {
    noteInsertAsked();
    element.focus();
    return;
  }
  if (element.matches(MARK_PILL)) {
    // Its × shows only under the mouse.
    (element.nextElementSibling as HTMLElement | null)?.click();
    return;
  }
  if (!stay) element.focus({ preventScroll: true });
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
      labels: hints.marks.map((hint) => hint.label),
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
      const picked = hints.marks.find((hint) => hint.label === step.label);
      const kind = action;
      if (picked && takesSeveral(picked.element, kind) && stroke !== stroke.toLowerCase()) {
        // With Shift the letters stay, for the next word. What opens now can move them.
        useEvilNavStore.setState({ hints: { ...hints, typed: "" } });
        activateHint(picked.element, kind, true);
        requestAnimationFrame(() => requestAnimationFrame(repositionHints));
        return true;
      }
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

export function repositionHints(): void {
  const { hints } = useEvilNavStore.getState();
  if (!hints) return;
  const layout = measureHintTags(hints.marks, hintedOverlay, layerReader());
  useEvilNavStore.setState({ hints: { ...hints, ...layout } });
}

/** Labels every target in the hint scope (hintScope). Says so when there is none. */
export function startHints(kind: HintAction): boolean {
  return startHintsIn(hintScope(kind), kind);
}

/**
 * How long hints in a menu or dialog wait for it to fade in. A stock menu is fully transparent
 * for its first frames, so `f` pressed right after it opens (F, a label, f) found nothing in it.
 */
const OVERLAY_FADE_MS = 400;

/** The frame of a pending look at a menu or dialog still fading in, 0 when there is none. */
let overlayWait = 0;

/** Looks at the overlay again each frame until it has targets, it closes, or the time is up. */
function awaitOverlay(scope: HintScope, kind: HintAction, pickLone: boolean, until: number): void {
  overlayWait = requestAnimationFrame(() => {
    overlayWait = 0;
    if (!scope.overlay?.isConnected) return;
    const read = layerReader();
    const targets = collectHintTargets(scope, read);
    if (targets.length > 0) {
      labelTargets(scope, targets, kind, pickLone, read);
    } else if (performance.now() < until) {
      awaitOverlay(scope, kind, pickLone, until);
    } else {
      showEvilFeedback(HINT_TEXT.none);
    }
  });
}

/**
 * Labels every target in a scope; with `pickLone`, a lone target is acted on at once. Says so
 * when there is none, after waiting briefly for a menu or dialog that is still fading in.
 */
export function startHintsIn(scope: HintScope, kind: HintAction, pickLone = false): boolean {
  cancelAnimationFrame(overlayWait);
  overlayWait = 0;
  const read = layerReader();
  const targets = collectHintTargets(scope, read);
  if (targets.length > 0) {
    labelTargets(scope, targets, kind, pickLone, read);
  } else if (scope.overlay) {
    awaitOverlay(scope, kind, pickLone, performance.now() + OVERLAY_FADE_MS);
  } else {
    showEvilFeedback(scope.none ?? HINT_TEXT.none);
  }
  return true;
}

function labelTargets(
  scope: HintScope,
  targets: readonly HintTarget[],
  kind: HintAction,
  pickLone: boolean,
  read: (element: Element) => HintLayer,
): void {
  if (pickLone && targets.length === 1) {
    activateHint(targets[0].element, kind);
    return;
  }
  const marks = makeMarks(scope, targets, kind, read);
  const layout = measureHintTags(marks, scope.overlay, read);
  action = kind;
  hintedOverlay = scope.overlay;
  beginEvilCapture(HINTS_CAPTURE);
  useEvilNavStore.setState({ hints: { typed: "", marks, ...layout } });
}

function makeMarks(
  scope: HintScope,
  targets: readonly HintTarget[],
  kind: HintAction,
  read: (element: Element) => HintLayer,
): EvilHintMark[] {
  const candidates: HintCandidate[] = targets.map((target) => ({
    centre: target.centre,
    preferred: scope.preferred?.contains(target.element) ?? false,
  }));
  const order = hintOrder(candidates, anchorPoint(scope.preferred));
  const labels = hintLabels(targets.length);
  return order.map((index, rank) => {
    const { element } = targets[index];
    const rect = read(element).rect;
    const popup = element.getAttribute("aria-haspopup");
    const family = hintFamily(
      {
        role: element.getAttribute("role"),
        popup: (Boolean(popup) && popup !== "false") || element.matches("select"),
        menuItem: element.matches('[data-menu-item="true"],[data-combobox-option-index]'),
        expanded: element.getAttribute("aria-expanded") === "true",
        marker: element.dataset.ypaseoHint,
        testId: element.dataset.testid,
        link: element.matches("a[href]"),
        textBox: isTextBox(element),
      },
      heldAction(element, kind),
    );
    return {
      element,
      family,
      label: labels[rank],
      x: Math.min(Math.max(0, rect.left), window.innerWidth - 24),
      y: Math.min(Math.max(0, rect.top), window.innerHeight - 18),
    };
  });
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
    label: "Mark a word or open something's context menu by its hint",
    description:
      "The second action of a hint, as holding does on a phone: a word of a word card, a play link " +
      "or a sentence's grammar is marked for your next message; anything else opens its menu.",
    aliases: ["avy", "right click", "menu", "hold", "ask about", "explain"],
    run: () => startHints("menu"),
  },
  {
    id: "yank-hint",
    label: "Copy something's text by its hint",
    aliases: ["avy", "copy text"],
    run: () => startHints("copy"),
  },
  {
    id: "hints-diagnose",
    label: "Copy hint diagnostics",
    description:
      "Copies, as JSON, every clickable element where hints look now: whether it got a hint, why " +
      "not, its rectangle and what the hit test returns at its centre.",
    aliases: ["debug hints", "avy"],
    // After the frame M-x closes in: its backdrop would cover every target.
    run: () => {
      requestAnimationFrame(() => requestAnimationFrame(() => void copyHintDiagnostics()));
      return true;
    },
  },
];
