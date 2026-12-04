// YPaseo fork: see YPASEO.md. Whether a link hint target is really on screen, as a pure function
// of rectangles and styles, so every hidden case is unit-tested without a DOM. hints.web.ts reads
// the page into these shapes.
//
// The rule: a target is hinted only when some point inside its visible part hits the target itself
// or one of its descendants. Its visible part is its rectangle cut down by the viewport and by every
// ancestor that clips (overflow other than visible). A transparent (opacity 0) or hidden
// (visibility other than visible) target is never hinted, whatever a hit test says: an element at
// opacity 0 still answers hit tests. A hit on an ancestor does not count: that is what an element
// clipped away, scrolled out, collapsed, or under a pointer-events:none layer looks like.

import type { HintPoint } from "./hint-labels";

export interface HintRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What the visibility rule reads from the target and from each ancestor, innermost first. */
export interface HintLayer {
  rect: HintRect;
  opacity: string;
  visibility: string;
  /** Whether it clips its content (overflow-x or overflow-y other than visible). Unused for the
   * target itself: it is the target's ancestors that cut it. */
  clips: boolean;
}

/** Why a candidate is not hinted, for the diagnostics copy (`hints-diagnose`). */
export type HintMiss =
  | "zero-size"
  | "outside-viewport"
  | "clipped"
  | "transparent"
  | "hidden"
  | "covered"
  | "skipped";

export type HintVisibility =
  | { ok: true; box: HintRect; centre: HintPoint }
  | { ok: false; miss: HintMiss };

function intersect(a: HintRect, b: HintRect): HintRect {
  return {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  };
}

function isEmpty(rect: HintRect): boolean {
  return rect.right <= rect.left || rect.bottom <= rect.top;
}

function centreOf(rect: HintRect): HintPoint {
  return { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };
}

/**
 * The part of the target the user can see, before the hit test: its rectangle inside the viewport
 * and inside every clipping ancestor, or why there is none.
 */
export function hintVisiblePart(input: {
  target: HintLayer;
  ancestors: readonly HintLayer[];
  viewport: HintRect;
}): HintVisibility {
  const { target, ancestors, viewport } = input;
  if (isEmpty(target.rect)) {
    return { ok: false, miss: "zero-size" };
  }
  if (target.visibility !== "visible") {
    return { ok: false, miss: "hidden" };
  }
  for (const layer of [target, ...ancestors]) {
    if (Number(layer.opacity) === 0) {
      return { ok: false, miss: "transparent" };
    }
  }
  let box = intersect(target.rect, viewport);
  if (isEmpty(box)) {
    return { ok: false, miss: "outside-viewport" };
  }
  for (const layer of ancestors) {
    if (!layer.clips) continue;
    box = intersect(box, layer.rect);
    if (isEmpty(box)) {
      return { ok: false, miss: "clipped" };
    }
  }
  return { ok: true, box, centre: centreOf(box) };
}

/** Where to try the hit test inside a visible part: its centre first, then four inner points, so a
 * badge over the centre of a button does not hide the whole button. */
export function hintSamplePoints(box: HintRect): HintPoint[] {
  const centre = centreOf(box);
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  const xs = [box.left + width / 4, box.right - width / 4];
  const ys = [box.top + height / 4, box.bottom - height / 4];
  return [centre, ...xs.flatMap((x) => ys.map((y) => ({ x, y })))];
}

/**
 * The first sample point at which the hit test lands on the target or inside it, or null.
 * `hitsTarget(point)` is the DOM's answer: whether the topmost element at the point is the target
 * or one of its descendants (an ancestor does not count).
 */
export function firstHintHit(
  box: HintRect,
  hitsTarget: (point: HintPoint) => boolean,
): HintPoint | null {
  return hintSamplePoints(box).find(hitsTarget) ?? null;
}
