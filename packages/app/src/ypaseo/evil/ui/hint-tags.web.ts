// YPaseo fork: see YPASEO.md. Where the hint tags are drawn, and keeping them on their targets
// while hints are open. commands/hints.web.ts decides the targets and their labels, and records
// each target's top-left corner in the mark; this file finds the target element again from that
// corner when hints open, places each tag beside its target (hint-placement.ts), and places the
// tags again when anything scrolls or the window resizes. Picking a label stays the command's
// job: only the drawing is here.
import { create } from "zustand";
import { collectHintTargets } from "../commands/hints.web";
import { stockDialogElement } from "../engine/focus.web";
import type { EvilHintMark } from "../engine/nav-store";
import { placeHintTags, type HintBox, type HintTarget } from "./hint-placement";

export interface HintTagSpot {
  x: number;
  y: number;
}

interface HintTagsState {
  /** The marks these spots were placed for; spots for older marks are ignored. */
  marks: readonly EvilHintMark[] | null;
  /** Each label's spot, or null while its target is out of view. */
  spots: ReadonlyMap<string, HintTagSpot | null>;
}

export const useHintTagsStore = create<HintTagsState>()(() => ({ marks: null, spots: new Map() }));

interface Placement {
  marks: readonly EvilHintMark[];
  elements: ReadonlyMap<string, HTMLElement>;
  scope: HTMLElement | null;
}

let placement: Placement | null = null;
let frame = 0;

/** The mark's corner as commands/hints.web.ts computed it from the element's rectangle. */
function cornerOf(element: HTMLElement): { x: number; y: number } {
  const rect = element.getBoundingClientRect();
  return {
    x: Math.min(Math.max(0, rect.left), window.innerWidth - 24),
    y: Math.min(Math.max(0, rect.top), window.innerHeight - 18),
  };
}

/** Finds each mark's target again: the hintable element whose corner the mark recorded. */
function matchTargets(
  marks: readonly EvilHintMark[],
  scope: HTMLElement | null,
): Map<string, HTMLElement> {
  const candidates = collectHintTargets(scope ?? document.body).map((element) => ({
    element,
    corner: cornerOf(element),
  }));
  const taken = new Set<HTMLElement>();
  const out = new Map<string, HTMLElement>();
  for (const mark of marks) {
    const found = candidates.find(
      (candidate) =>
        !taken.has(candidate.element) &&
        Math.abs(candidate.corner.x - mark.x) < 1 &&
        Math.abs(candidate.corner.y - mark.y) < 1,
    );
    if (found) {
      taken.add(found.element);
      out.set(mark.label, found.element);
    }
  }
  return out;
}

/** Where the element's own text starts, if it shows any: a tag in front of it stops there. */
function textLeftOf(element: HTMLElement, box: DOMRect): number | null {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    return box.left + parseFloat(getComputedStyle(element).paddingLeft || "0");
  }
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(), seen = 0; node && seen < 40; node = walker.nextNode()) {
    seen += 1;
    if (!node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && rect.bottom > box.top && rect.top < box.bottom) {
      return rect.left;
    }
  }
  return null;
}

function overlaps(rect: DOMRect, box: HintBox): boolean {
  return (
    rect.left < box.right && box.left < rect.right && rect.top < box.bottom && box.top < rect.bottom
  );
}

/** Whether the page shows no words inside the box (sampled at three points along its middle). */
function showsNoText(box: HintBox): boolean {
  const y = (box.top + box.bottom) / 2;
  const range = document.createRange();
  for (const x of [box.left + 2, (box.left + box.right) / 2, box.right - 2]) {
    const hit = document
      .elementsFromPoint(x, y)
      .find((element) => !element.closest(".ev-hints, .ev-modeline"));
    if (!hit) continue;
    for (const node of hit.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
      range.selectNodeContents(node);
      if ([...range.getClientRects()].some((rect) => overlaps(rect, box))) return false;
    }
  }
  return true;
}

function boundsOf(scope: HTMLElement | null): HintBox {
  if (scope?.isConnected) {
    const rect = scope.getBoundingClientRect();
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
  }
  return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
}

function targetOf(element: HTMLElement | undefined, bounds: HintBox): HintTarget | null {
  if (!element?.isConnected) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const box = {
    left: Math.max(rect.left, bounds.left),
    top: Math.max(rect.top, bounds.top),
    right: Math.min(rect.right, bounds.right),
    bottom: Math.min(rect.bottom, bounds.bottom),
  };
  if (box.right <= box.left || box.bottom <= box.top) return null;
  return { box, textLeft: textLeftOf(element, rect) };
}

function place(): void {
  if (!placement) return;
  const { marks, elements, scope } = placement;
  const bounds = boundsOf(scope);
  const labels = marks.map((mark) => mark.label);
  const spots = placeHintTags({
    targets: marks.map((mark) => targetOf(elements.get(mark.label), bounds)),
    labels,
    bounds,
    isFree: showsNoText,
  });
  // A mark whose element was not found again keeps the corner the command gave it.
  const spotOf = (mark: EvilHintMark, index: number): HintTagSpot | null =>
    elements.has(mark.label) ? (spots[index] ?? null) : { x: mark.x, y: mark.y };
  useHintTagsStore.setState({
    marks,
    spots: new Map(marks.map((mark, index) => [mark.label, spotOf(mark, index)])),
  });
}

function placeSoon(): void {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    place();
  });
}

/**
 * Starts drawing the tags of newly opened hints, and keeps them on their targets through scrolls
 * and resizes until the returned function stops it.
 */
export function followHintTargets(marks: readonly EvilHintMark[]): () => void {
  const scope = stockDialogElement();
  placement = { marks, elements: matchTargets(marks, scope), scope };
  place();
  window.addEventListener("scroll", placeSoon, { capture: true, passive: true });
  window.addEventListener("resize", placeSoon);
  return () => {
    window.removeEventListener("scroll", placeSoon, { capture: true });
    window.removeEventListener("resize", placeSoon);
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    placement = null;
    useHintTagsStore.setState({ marks: null, spots: new Map() });
  };
}
