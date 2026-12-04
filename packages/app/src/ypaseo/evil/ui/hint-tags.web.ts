// YPaseo fork: see YPASEO.md. Where the hint tags are drawn, and keeping them on their targets
// while hints are open. commands/hints.web.ts decides the targets and their labels, and records
// each target's top-left corner in the mark; this file takes the target elements from it when hints
// open, places each tag beside its target (hint-placement.ts), and places the tags again when
// anything scrolls or the window resizes. Picking a label stays the command's
// job: only the drawing is here.
import { create } from "zustand";
import { openHintTargets } from "../commands/hints.web";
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

/** Rendered tag sizes by label length (capitals in a monospace font all have one width). */
let tagSizes = new Map<number, { width: number; height: number }>();

/** The size of a tag the page has drawn, by label length; a hidden probe before the first one.
 * Placement must know it exactly, or two tags it keeps apart overlap and one at the window's edge
 * pokes past it. */
function measuredTagSize(label: string): { width: number; height: number } {
  let size = tagSizes.get(label.length);
  if (!size) {
    const drawn = [...document.querySelectorAll<HTMLElement>(".ev-hints .ev-hint")].find(
      (tag) => (tag.textContent ?? "").length === label.length,
    );
    const probe = drawn ? null : document.createElement("span");
    if (probe) {
      probe.className = "ev-hint";
      probe.style.visibility = "hidden";
      probe.textContent = "W".repeat(label.length);
      document.body.appendChild(probe);
    }
    const rect = (drawn ?? probe)?.getBoundingClientRect();
    probe?.remove();
    size = { width: Math.ceil(rect?.width ?? 0), height: Math.ceil(rect?.height ?? 0) };
    tagSizes.set(label.length, size);
  }
  return size;
}

function place(): void {
  if (!placement) return;
  const { marks, elements, scope } = placement;
  const bounds = boundsOf(scope);
  const labels = marks.map((mark) => mark.label);
  // A mark whose element was not found again is placed at the corner the command gave it, as a
  // small target, so it too keeps clear of the other tags.
  const targetOfMark = (mark: EvilHintMark): HintTarget | null => {
    const element = elements.get(mark.label);
    if (element) return targetOf(element, bounds);
    const box = { left: mark.x, top: mark.y, right: mark.x + 16, bottom: mark.y + 16 };
    return { box, textLeft: null };
  };
  const spots = placeHintTags({
    targets: marks.map(targetOfMark),
    labels,
    bounds,
    isFree: showsNoText,
    tagSize: measuredTagSize,
  });
  useHintTagsStore.setState({
    marks,
    spots: new Map(
      marks.map((mark, index): [string, HintTagSpot | null] => [mark.label, spots[index] ?? null]),
    ),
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
  placement = { marks, elements: openHintTargets(), scope };
  tagSizes = new Map();
  place();
  // Once the tags are drawn (and their font has loaded), place them again at their real size.
  const remeasure = () => {
    tagSizes = new Map();
    placeSoon();
  };
  requestAnimationFrame(remeasure);
  void document.fonts?.ready.then(remeasure);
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
